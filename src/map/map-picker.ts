/**
 * OpenStreetMap のラスタータイルを並べた簡易マップピッカー。
 *
 * - クリックした点を順に繋いで経路を作る（ルーティング API は使わない）
 * - ドラッグで移動、ホイール / ボタンで拡大縮小
 * - タイルが読めないときはヒントを出し、経路選択そのものは継続できる
 *   （タイルは表示だけの用途で、経路は緯度経度から直接作る）
 */
import { formatDistance } from '../core/pace';
import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  TILE_SIZE,
  clampZoom,
  latLonToWorldPx,
  pathDistanceM,
  worldPxToLatLon,
  type LatLon,
} from './mercator';

const TILE_URL = (z: number, x: number, y: number): string =>
  `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

/** 多摩川・ガス橋付近。サンプルコースの起点に合わせている。 */
const HOME: LatLon = { lat: 35.5705, lon: 139.6748 };
const MAX_POINTS = 40;

export interface MapPickerElements {
  view: HTMLElement;
  layer: HTMLElement;
  overlay: SVGSVGElement;
  hint: HTMLElement;
  distance: HTMLElement;
  apply: HTMLButtonElement;
  undo: HTMLButtonElement;
  clear: HTMLButtonElement;
  zoomIn: HTMLButtonElement;
  zoomOut: HTMLButtonElement;
}

export class MapPicker {
  private center: LatLon = { ...HOME };
  private zoom = DEFAULT_ZOOM;
  private points: LatLon[] = [];

  private tileEls = new Map<string, HTMLImageElement>();
  private frame = 0;
  private loadedTiles = 0;
  private failedTiles = 0;

  private dragging = false;
  private pointerId: number | null = null;
  private startClientX = 0;
  private startClientY = 0;
  private startCenterPx = { x: 0, y: 0 };
  private moved = false;
  private disposed = false;

  constructor(
    private readonly els: MapPickerElements,
    private readonly onApply: (points: LatLon[]) => void,
  ) {
    this.bind();
  }

  /** モーダルを表示した直後に呼ぶ。サイズ確定後にタイルを並べる。 */
  open(): void {
    requestAnimationFrame(() => {
      this.render();
      this.els.view.focus?.();
    });
  }

  close(): void {
    this.dragging = false;
    this.pointerId = null;
    this.els.view.classList.remove('is-dragging');
  }

  /** 選択済みの経路を消す（コースを適用した後など）。 */
  reset(): void {
    this.points = [];
    this.render();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.els.view.removeEventListener('pointerdown', this.handlePointerDown);
    this.els.view.removeEventListener('pointermove', this.handlePointerMove);
    this.els.view.removeEventListener('pointerup', this.handlePointerUp);
    this.els.view.removeEventListener('pointercancel', this.handlePointerUp);
    this.els.view.removeEventListener('wheel', this.handleWheel);
    this.els.zoomIn.removeEventListener('click', this.zoomIn);
    this.els.zoomOut.removeEventListener('click', this.zoomOut);
    this.els.undo.removeEventListener('click', this.undo);
    this.els.clear.removeEventListener('click', this.clear);
    this.els.apply.removeEventListener('click', this.apply);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.tileEls.clear();
    this.els.layer.replaceChildren();
  }

  // ------------------------------------------------------------------ 操作

  private undo = (): void => {
    this.points.pop();
    this.render();
  };

  private clear = (): void => {
    this.points = [];
    this.render();
  };

  private apply = (): void => {
    if (this.points.length < 2) return;
    this.onApply([...this.points]);
  };

  private zoomIn = (): void => this.zoomAt(this.zoom + 1, {
    x: this.els.view.clientWidth / 2,
    y: this.els.view.clientHeight / 2,
  });

  private zoomOut = (): void => this.zoomAt(this.zoom - 1, {
    x: this.els.view.clientWidth / 2,
    y: this.els.view.clientHeight / 2,
  });

  private zoomAt(nextZoom: number, anchor: { x: number; y: number }): void {
    const clamped = clampZoom(nextZoom);
    if (clamped === this.zoom) return;

    const anchorPoint = this.latLonAt(anchor);
    this.zoom = clamped;
    // 拡大後も同じ地理座標が同じ画面位置に来るよう中心をずらす。
    const world = latLonToWorldPx(anchorPoint, this.zoom);
    const centerPx = {
      x: world.x + this.els.view.clientWidth / 2 - anchor.x,
      y: world.y + this.els.view.clientHeight / 2 - anchor.y,
    };
    this.center = worldPxToLatLon(centerPx.x, centerPx.y, this.zoom);
    this.loadedTiles = 0;
    this.failedTiles = 0;
    this.render();
  }

  // ------------------------------------------------------------------ 入力

  private bind(): void {
    this.els.view.addEventListener('pointerdown', this.handlePointerDown);
    this.els.view.addEventListener('pointermove', this.handlePointerMove);
    this.els.view.addEventListener('pointerup', this.handlePointerUp);
    this.els.view.addEventListener('pointercancel', this.handlePointerUp);
    this.els.view.addEventListener('wheel', this.handleWheel, { passive: false });
    this.els.zoomIn.addEventListener('click', this.zoomIn);
    this.els.zoomOut.addEventListener('click', this.zoomOut);
    this.els.undo.addEventListener('click', this.undo);
    this.els.clear.addEventListener('click', this.clear);
    this.els.apply.addEventListener('click', this.apply);
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.dragging = true;
    this.moved = false;
    this.pointerId = event.pointerId;
    this.startClientX = event.clientX;
    this.startClientY = event.clientY;
    this.startCenterPx = this.centerPx();
    this.els.view.setPointerCapture(event.pointerId);
    this.els.view.classList.add('is-dragging');
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.pointerId) return;
    const dx = event.clientX - this.startClientX;
    const dy = event.clientY - this.startClientY;
    if (Math.abs(dx) + Math.abs(dy) > 4) this.moved = true;
    if (!this.moved) return;

    this.center = worldPxToLatLon(
      this.startCenterPx.x - dx,
      this.startCenterPx.y - dy,
      this.zoom,
    );
    this.renderSoon();
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.pointerId) return;
    this.dragging = false;
    this.pointerId = null;
    this.els.view.classList.remove('is-dragging');
    if (this.els.view.hasPointerCapture(event.pointerId)) {
      this.els.view.releasePointerCapture(event.pointerId);
    }

    if (!this.moved) {
      const point = this.latLonAt({
        x: event.clientX - this.els.view.getBoundingClientRect().left,
        y: event.clientY - this.els.view.getBoundingClientRect().top,
      });
      if (this.points.length >= MAX_POINTS) {
        this.els.hint.textContent = `地点は ${MAX_POINTS} 個までです。不要な地点を「1つ戻す」で消してください。`;
        return;
      }
      this.points.push(point);
      this.render();
    }
  };

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const rect = this.els.view.getBoundingClientRect();
    this.zoomAt(this.zoom + (event.deltaY < 0 ? 1 : -1), {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  };

  // ------------------------------------------------------------------ 描画

  private centerPx(): { x: number; y: number } {
    return latLonToWorldPx(this.center, this.zoom);
  }

  private latLonAt(screen: { x: number; y: number }): LatLon {
    const center = this.centerPx();
    const worldX = center.x - this.els.view.clientWidth / 2 + screen.x;
    const worldY = center.y - this.els.view.clientHeight / 2 + screen.y;
    return worldPxToLatLon(worldX, worldY, this.zoom);
  }

  private screenAt(point: LatLon): { x: number; y: number } {
    const world = latLonToWorldPx(point, this.zoom);
    const center = this.centerPx();
    return {
      x: world.x - center.x + this.els.view.clientWidth / 2,
      y: world.y - center.y + this.els.view.clientHeight / 2,
    };
  }

  private renderSoon(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private render(): void {
    if (this.disposed) return;
    const width = this.els.view.clientWidth;
    const height = this.els.view.clientHeight;
    if (width === 0 || height === 0) return;

    this.renderTiles(width, height);
    this.renderOverlay(width, height);
    this.renderControls();
  }

  private renderTiles(width: number, height: number): void {
    const center = this.centerPx();
    const left = center.x - width / 2;
    const top = center.y - height / 2;
    const x0 = Math.floor(left / TILE_SIZE);
    const y0 = Math.floor(top / TILE_SIZE);
    const x1 = Math.floor((left + width) / TILE_SIZE);
    const y1 = Math.floor((top + height) / TILE_SIZE);
    const maxTile = 2 ** this.zoom - 1;
    const wanted = new Set<string>();

    for (let ty = y0; ty <= y1; ty++) {
      if (ty < 0 || ty > maxTile) continue;
      for (let tx = x0; tx <= x1; tx++) {
        const wrappedX = ((tx % (maxTile + 1)) + maxTile + 1) % (maxTile + 1);
        const key = `${this.zoom}/${wrappedX}/${ty}`;
        if (wanted.has(key)) continue;
        wanted.add(key);

        let img = this.tileEls.get(key);
        if (!img) {
          img = document.createElement('img');
          img.alt = '';
          img.decoding = 'async';
          img.loading = 'lazy';
          img.draggable = false;
          img.className = 'map-tile';
          img.addEventListener('load', () => {
            this.loadedTiles++;
          });
          img.addEventListener('error', () => {
            this.failedTiles++;
            img?.classList.add('is-missing');
            this.updateHint();
          });
          img.src = TILE_URL(this.zoom, wrappedX, ty);
          this.tileEls.set(key, img);
          this.els.layer.append(img);
        }
        img.style.transform = `translate3d(${tx * TILE_SIZE - left}px, ${ty * TILE_SIZE - top}px, 0)`;
      }
    }

    for (const [key, img] of this.tileEls) {
      if (!wanted.has(key)) {
        img.remove();
        this.tileEls.delete(key);
      }
    }
  }

  private renderOverlay(width: number, height: number): void {
    const svg = this.els.overlay;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.replaceChildren();

    const namespace = 'http://www.w3.org/2000/svg';
    const make = <K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] =>
      document.createElementNS(namespace, name);

    const screenPoints = this.points.map((point) => this.screenAt(point));

    if (screenPoints.length > 1) {
      const line = make('polyline');
      line.setAttribute(
        'points',
        screenPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' '),
      );
      line.setAttribute('class', 'map-path');
      svg.append(line);
    }

    screenPoints.forEach((point, index) => {
      const circle = make('circle');
      circle.setAttribute('cx', point.x.toFixed(1));
      circle.setAttribute('cy', point.y.toFixed(1));
      circle.setAttribute('r', index === 0 || index === screenPoints.length - 1 ? '7' : '4.5');
      circle.setAttribute('class', 'map-point');
      svg.append(circle);

      if (screenPoints.length <= 20) {
        const label = make('text');
        label.setAttribute('x', (point.x + 10).toFixed(1));
        label.setAttribute('y', (point.y - 8).toFixed(1));
        label.setAttribute('class', 'map-point-label');
        label.textContent = String(index + 1);
        svg.append(label);
      }
    });
  }

  private renderControls(): void {
    const distance = pathDistanceM(this.points);
    this.els.distance.textContent = formatDistance(distance);
    this.els.apply.disabled = this.points.length < 2;
    this.els.undo.disabled = this.points.length === 0;
    this.els.clear.disabled = this.points.length === 0;
    this.els.zoomIn.disabled = this.zoom >= MAX_ZOOM;
    this.els.zoomOut.disabled = this.zoom <= MIN_ZOOM;
    this.updateHint();
  }

  private updateHint(): void {
    if (this.failedTiles > 0 && this.loadedTiles === 0) {
      this.els.hint.textContent =
        '地図タイルを読み込めませんでした（オフラインの可能性）。経路の選択はできますが、地図は表示されません。';
      this.els.hint.classList.add('is-warning');
      return;
    }

    this.els.hint.classList.remove('is-warning');
    this.els.hint.textContent =
      this.points.length === 0
        ? '地図をクリックして経路をなぞります。2 地点以上で走行できます。'
        : `${this.points.length} 地点を選択中。地図をクリックして追加、ドラッグで移動、ホイールで拡大縮小。`;
  }
}
