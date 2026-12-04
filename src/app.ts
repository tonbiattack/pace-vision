import * as THREE from 'three';
import { PaceEngine } from './core/engine';
import type { RunStatus } from './core/engine';
import { poseAt } from './core/course';
import type { Course } from './core/course';
import { parseGpxFile } from './core/gpx';
import { compareRun, parseActualRun, type ActualRun } from './core/actual-run';
import { DEFAULT_PACE_SEC, clampPace, formatDistance, formatDuration, formatPace } from './core/pace';
import { buildSampleCourse } from './core/sample';
import { buildMapCourse } from './core/map-course';
import { MapPicker, type MapPickerElements } from './map/map-picker';
import type { LatLon } from './map/mercator';
import { RunnerCamera } from './scene/camera';
import { World } from './scene/world';
import { Ui, type HudState } from './ui/ui';

/**
 * アプリ全体の組み立て。
 * エンジン（純粋な状態）→ 姿勢 → カメラ → 世界、の順に毎フレーム更新する。
 */
export class App {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly runnerCamera = new RunnerCamera();
  private readonly ui: Ui;

  private course: Course;
  private world: World;
  private engine: PaceEngine;

  private frameHandle = 0;
  private lastTimestamp = 0;
  private lastHudAt = 0;
  private lastDistanceM = 0;
  private night = false;
  private hudVisible = true;
  private disposeOnHide = false;
  private firstFrame = true;
  private stopped = false;
  private lastStatus: RunStatus = 'ready';
  private actualRun: ActualRun | null = null;
  private mapPicker: MapPicker | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setClearColor(0x0a1014, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.course = buildSampleCourse();
    this.engine = new PaceEngine({
      totalDistanceM: this.course.totalDistanceM,
      paceSecPerKm: DEFAULT_PACE_SEC,
    });
    this.world = new World(this.scene, this.course);

    this.ui = new Ui({
      onTogglePlay: () => this.togglePlay(),
      onReset: () => this.reset(),
      onSeekRatio: (ratio) => this.seekRatio(ratio),
      onNudge: (delta) => this.seekBy(delta),
      onPaceChange: (pace) => this.setPace(pace),
      onCourseFile: (file) => void this.loadGpx(file),
      onSampleCourse: () => this.loadSample(),
      onActualFile: (file) => void this.loadActualFile(file),
      onSampleActual: () => void this.loadSampleActual(),
      onOpenCompare: () => this.openCompare(),
      onOpenMap: () => this.openMap(),
      onToggleTimeOfDay: () => this.toggleTimeOfDay(),
      onSettingsChange: (settings) => this.applySettings(settings),
    });

    this.ui.setCourse(this.course);
    this.ui.setPace(this.engine.paceSecPerKm);
    this.applySettings(this.ui.getSettings());
    this.ui.setNight(this.night);

    this.bindEvents();
    this.resize();
    this.snapCamera();

    this.frameHandle = requestAnimationFrame(this.tick);

    if (import.meta.env.DEV) {
      (window as unknown as { __paceApp?: App }).__paceApp = this;
    }
  }

  // ------------------------------------------------------------------ loop

  private tick = (now: number): void => {
    if (this.stopped) return;
    this.frameHandle = requestAnimationFrame(this.tick);

    const rawDt = this.lastTimestamp === 0 ? 0 : (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    // タブ復帰や重いフレームでワープしないよう上限を設ける
    const dt = Math.min(0.1, Math.max(0, rawDt));

    if (this.engine.isActive) this.engine.tick(dt);
    const snapshot = this.engine.snapshot();

    const pose = poseAt(this.course, snapshot.distanceM);
    const lookAhead = 10 + Math.min(18, snapshot.speedMps * 3.4);
    const remaining = snapshot.totalDistanceM - snapshot.distanceM;
    // 終端では注視点が自分自身になり lookAt が壊れるため、その場合は
    // カメラ側の前方フォールバックに任せる（ahead=null）。
    const ahead = remaining > 1 ? poseAt(this.course, snapshot.distanceM + Math.min(lookAhead, remaining - 0.01)) : null;

    const moved = Math.abs(snapshot.distanceM - this.lastDistanceM);
    this.lastDistanceM = snapshot.distanceM;

    // シークやコース切替の直後は、補間で飛ばず即座に合わせる
    if (moved > 40) this.runnerCamera.requestSnap();

    this.runnerCamera.update(dt, pose, ahead, snapshot.speedMps, moved);
    this.world.update(dt, this.runnerCamera.camera.position, snapshot.status === 'running');
    this.renderer.render(this.scene, this.runnerCamera.camera);

    if (this.firstFrame) {
      this.firstFrame = false;
      this.ui.setLoading(false);
    }

    if (snapshot.status !== this.lastStatus) {
      if (snapshot.status === 'finished') {
        this.ui.toast('完走しました。おつかれさまでした。');
      }
      this.lastStatus = snapshot.status;
    }

    if (now - this.lastHudAt > 90) {
      this.lastHudAt = now;
      const state: HudState = {
        distanceM: snapshot.distanceM,
        elapsedSec: snapshot.elapsedSec,
        // 停止中は目標ペースではなく実際の速度（0）を出す
        speedMps: snapshot.status === 'running' ? snapshot.speedMps : 0,
        paceSecPerKm: snapshot.paceSecPerKm,
        remainingM: snapshot.remainingM,
        progress: snapshot.progress,
        status: snapshot.status,
      };
      this.ui.render(state);
      this.ui.setExaggerationHint(snapshot.status === 'running' ? snapshot.speedMps : 0);
    }
  };

  // --------------------------------------------------------------- actions

  private togglePlay(): void {
    if (this.engine.status === 'running') {
      this.engine.pause();
    } else {
      if (this.engine.status === 'finished') {
        this.engine.reset();
        this.snapCamera();
      }
      this.engine.start();
    }
    this.pushHud();
  }

  private reset(): void {
    this.engine.reset();
    this.lastDistanceM = 0;
    this.snapCamera();
    this.pushHud();
  }

  private seekRatio(ratio: number): void {
    const target = Math.max(0, Math.min(1, ratio)) * this.course.totalDistanceM;
    this.engine.seek(target);
    this.lastDistanceM = this.engine.distanceM;
    this.snapCamera();
    this.pushHud();
  }

  private seekBy(deltaM: number): void {
    this.engine.seek(this.engine.distanceM + deltaM);
    this.lastDistanceM = this.engine.distanceM;
    this.snapCamera();
    this.pushHud();
  }

  private setPace(paceSecPerKm: number): void {
    const applied = this.engine.setPace(paceSecPerKm);
    this.ui.setPace(applied);
    this.pushHud();
  }

  private adjustPace(deltaSec: number): void {
    this.setPace(clampPace(this.engine.paceSecPerKm + deltaSec));
  }

  private toggleTimeOfDay(): void {
    this.night = !this.night;
    this.world.setTimeOfDay(this.night ? 1 : 0);
    this.ui.setNight(this.night);
  }

  private applySettings(settings: { bob: boolean; exaggeration: boolean; fov: number }): void {
    this.runnerCamera.settings.bob = settings.bob;
    this.runnerCamera.settings.exaggeration = settings.exaggeration;
    this.runnerCamera.settings.fov = settings.fov;
    this.ui.setExaggerationHint(this.engine.speedMps);
  }

  private toggleHud(): void {
    this.hudVisible = !this.hudVisible;
    this.ui.setHudVisible(this.hudVisible);
  }

  private snapCamera(): void {
    this.runnerCamera.requestSnap();
  }

  private pushHud(): void {
    const snapshot = this.engine.snapshot();
    this.ui.render({
      distanceM: snapshot.distanceM,
      elapsedSec: snapshot.elapsedSec,
      speedMps: snapshot.speedMps,
      paceSecPerKm: snapshot.paceSecPerKm,
      remainingM: snapshot.remainingM,
      progress: snapshot.progress,
      status: snapshot.status,
    });
  }

  // ---------------------------------------------------------------- courses

  private async loadGpx(file: File): Promise<void> {
    this.ui.setLoading(true, `${file.name} を解析しています…`);
    await nextPaint();

    try {
      const result = await parseGpxFile(file);
      if (!result.course) {
        this.ui.setLoading(false);
        this.ui.toast(result.error ?? 'GPX を読み込めませんでした。', 'error');
        return;
      }
      this.replaceCourse(result.course);
      this.ui.setLoading(false);
      const warning = result.warnings[0];
      this.ui.toast(
        warning
          ? `「${result.course.name}」を読み込みました（${formatDistance(result.course.totalDistanceM)}）。${warning}`
          : `「${result.course.name}」を読み込みました（${formatDistance(result.course.totalDistanceM)}）`,
        'info',
      );
    } catch (error) {
      this.ui.setLoading(false);
      this.ui.toast(error instanceof Error ? error.message : 'GPX の読み込みに失敗しました。', 'error');
    }
  }

  private loadSample(): void {
    this.replaceCourse(buildSampleCourse());
    this.ui.toast('サンプルコース（多摩川河川敷）に戻しました。');
  }

  // ------------------------------------------------------------- comparison

  private async loadActualFile(file: File): Promise<void> {
    this.ui.setActualStatus(`${file.name} を解析しています…`);
    await nextPaint();
    try {
      const result = await parseActualRunFile(file);
      if (!result.run) {
        this.actualRun = null;
        this.ui.setActualStatus(result.error ?? '実測 GPX を読み込めませんでした。', 'error');
        this.ui.toast(result.error ?? '実測 GPX を読み込めませんでした。', 'error');
        return;
      }
      this.actualRun = result.run;
      this.ui.setActualStatus(
        `実測「${result.run.name}」 ${formatPace(result.run.averagePaceSecPerKm)} /km・${formatDistance(
          result.run.totalDistanceM,
        )}（${formatDuration(result.run.durationSec)}）`,
        'ready',
      );
      this.ui.toast(`実測「${result.run.name}」を読み込みました。比較を表示できます。`);
    } catch (error) {
      this.actualRun = null;
      const message = error instanceof Error ? error.message : '実測 GPX の読み込みに失敗しました。';
      this.ui.setActualStatus(message, 'error');
      this.ui.toast(message, 'error');
    }
  }

  private async loadSampleActual(): Promise<void> {
    if (!this.course.id.startsWith('sample:')) {
      this.loadSample();
    }
    try {
      const url = new URL('sample-actual.gpx', document.baseURI).href;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`サンプル実測を取得できませんでした（HTTP ${response.status}）`);
      const text = await response.text();
      const result = parseActualRun(text, { fileName: 'sample-actual.gpx' });
      if (!result.run) {
        this.actualRun = null;
        this.ui.setActualStatus(result.error ?? 'サンプル実測を読み込めませんでした。', 'error');
        return;
      }
      this.actualRun = result.run;
      this.ui.setActualStatus(
        `実測「${result.run.name}」 ${formatPace(result.run.averagePaceSecPerKm)} /km・${formatDistance(
          result.run.totalDistanceM,
        )}（${formatDuration(result.run.durationSec)}）`,
        'ready',
      );
    } catch (error) {
      this.actualRun = null;
      this.ui.setActualStatus(
        error instanceof Error ? error.message : 'サンプル実測の読み込みに失敗しました。',
        'error',
      );
    }
  }

  private openCompare(): void {
    if (!this.actualRun) {
      this.ui.toast('先に実測 GPX を読み込んでください。', 'error');
      return;
    }
    this.ui.showComparison(compareRun(this.actualRun, this.engine.paceSecPerKm, this.course.totalDistanceM));
  }

  private openMap(): void {
    const modal = document.getElementById('map');
    if (!modal) return;

    this.ui.closeSettings();
    modal.hidden = false;

    if (!this.mapPicker) {
      const element = <T extends Element>(id: string): T => {
        const found = document.getElementById(id);
        if (!found) throw new Error(`UI 要素が見つかりません: #${id}`);
        return found as unknown as T;
      };

      const elements: MapPickerElements = {
        view: element('map-canvas'),
        layer: element('map-tiles'),
        overlay: element<SVGSVGElement>('map-overlay'),
        hint: element('map-hint'),
        distance: element('map-distance'),
        apply: element<HTMLButtonElement>('btn-map-apply'),
        undo: element<HTMLButtonElement>('btn-map-undo'),
        clear: element<HTMLButtonElement>('btn-map-clear'),
        zoomIn: element<HTMLButtonElement>('btn-map-zoom-in'),
        zoomOut: element<HTMLButtonElement>('btn-map-zoom-out'),
      };
      this.mapPicker = new MapPicker(elements, (points) => this.applyMapCourse(points));
    }
    this.mapPicker.open();
  }

  private closeMap(): void {
    this.mapPicker?.close();
    const modal = document.getElementById('map');
    if (modal) modal.hidden = true;
  }

  private applyMapCourse(points: LatLon[]): void {
    try {
      const course = buildMapCourse(points);
      this.replaceCourse(course);
      this.mapPicker?.reset();
      this.closeMap();
      this.ui.toast(
        `地図のコースを読み込みました（${formatDistance(course.totalDistanceM)}）`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'コースを作成できませんでした';
      this.ui.toast(message, 'error');
    }
  }

  private replaceCourse(course: Course): void {
    const pace = this.engine.paceSecPerKm;
    this.engine.pause();

    this.world.dispose();
    this.world = new World(this.scene, course);
    this.world.setTimeOfDay(this.night ? 1 : 0);

    this.course = course;
    this.engine = new PaceEngine({ totalDistanceM: course.totalDistanceM, paceSecPerKm: pace });
    this.actualRun = null;
    this.ui.setActualStatus('未読み込み');
    this.lastDistanceM = 0;
    this.ui.setCourse(course);
    this.ui.setPace(pace);
    this.snapCamera();
    this.pushHud();
  }

  // ---------------------------------------------------------------- events

  private bindEvents(): void {
    window.addEventListener('resize', this.resize, { passive: true });
    window.addEventListener('orientationchange', this.resize, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.disposeOnHide = this.engine.status === 'running';
        if (this.disposeOnHide) this.engine.pause();
        this.lastTimestamp = 0;
      } else {
        if (this.disposeOnHide) this.engine.start();
        this.disposeOnHide = false;
        this.lastTimestamp = 0;
      }
    });

    window.addEventListener('keydown', this.onKeyDown);

    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.stop();
      this.ui.fatal(
        'GPU の描画コンテキストが失われました。ページを再読み込みすると復帰します。',
      );
    });
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName ?? '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
    if (target?.getAttribute('role') === 'slider') return;

    for (const id of ['help', 'compare', 'map']) {
      const modal = document.getElementById(id);
      if (modal && !modal.hidden) return;
    }
    const settings = document.getElementById('settings');
    if (settings && settings.classList.contains('is-open') && event.key !== 'Escape') return;

    switch (event.key) {
      case ' ':
        event.preventDefault();
        if (tag === 'BUTTON') (target as HTMLButtonElement).blur();
        this.togglePlay();
        break;
      case 'r':
      case 'R':
        event.preventDefault();
        this.reset();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        this.seekBy(-50);
        break;
      case 'ArrowRight':
        event.preventDefault();
        this.seekBy(50);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.adjustPace(-5);
        break;
      case 'ArrowDown':
        event.preventDefault();
        this.adjustPace(5);
        break;
      case '+':
      case '=':
        event.preventDefault();
        this.adjustPace(-1);
        break;
      case '-':
      case '_':
        event.preventDefault();
        this.adjustPace(1);
        break;
      case 'h':
      case 'H':
        this.toggleHud();
        break;
      case 'n':
      case 'N':
        this.toggleTimeOfDay();
        break;
      case '?':
        document.getElementById('btn-help')?.click();
        break;
      default:
        break;
    }
  };

  private resize = (): void => {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.runnerCamera.setAspect(width / Math.max(1, height));
  };

  // ---------------------------------------------------------------- teardown

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.frameHandle);
    this.frameHandle = 0;
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('orientationchange', this.resize);
    window.removeEventListener('keydown', this.onKeyDown);
    this.world.dispose();
    this.renderer.dispose();
  }
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

async function parseActualRunFile(file: File): Promise<ReturnType<typeof parseActualRun>> {
  const text = await file.text();
  return parseActualRun(text, { fileName: file.name });
}
