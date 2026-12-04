import {
  PACE_PRESETS,
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  parsePaceInput,
} from '../core/pace';
import type { Course } from '../core/course';
import type { RunStatus } from '../core/engine';
import type { RunComparison } from '../core/actual-run';

export interface UiSettings {
  bob: boolean;
  exaggeration: boolean;
  fov: number;
}

export interface HudState {
  distanceM: number;
  elapsedSec: number;
  speedMps: number;
  paceSecPerKm: number;
  remainingM: number;
  progress: number;
  status: RunStatus;
}

export interface UiCallbacks {
  onTogglePlay: () => void;
  onReset: () => void;
  onSeekRatio: (ratio: number) => void;
  onNudge: (deltaM: number) => void;
  onPaceChange: (paceSecPerKm: number) => void;
  onCourseFile: (file: File) => void;
  onSampleCourse: () => void;
  onActualFile: (file: File) => void;
  onSampleActual: () => void;
  onOpenCompare: () => void;
  onOpenMap: () => void;
  onToggleTimeOfDay: () => void;
  onSettingsChange: (settings: UiSettings) => void;
}

const SETTINGS_KEY = 'pace-vision:settings:v1';

export class Ui {
  private readonly $ = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`UI 要素が見つかりません: #${id}`);
    return element as T;
  };

  private dragging = false;
  private toastTimer: number | null = null;
  private settings: UiSettings = { bob: true, exaggeration: false, fov: 68 };
  private lastStatus: RunStatus = 'ready';
  private lastPace = -1;

  constructor(private readonly callbacks: UiCallbacks) {
    this.settings = this.loadSettings();
    this.buildPresets();
    this.bindControls();
    this.applySettingsToInputs();
    this.bindSettingsPanel();
    this.bindHelp();
    this.bindCompare();
    this.bindMap();
    this.bindDropZone();
    this.bindProgress();
    this.setHudVisible(true);
    this.setText('course-name', '読み込み中…');
  }

  // ------------------------------------------------------------------ state

  setCourse(course: Course): void {
    this.setText('course-name', course.name);
    this.setText('course-distance', formatDistance(course.totalDistanceM));
    this.buildProgressDecorations(course);
    this.buildCourseDetail(course);
    if (this.lastPace > 0) this.syncPaceInput(this.lastPace);
  }

  /** visible=true で表示、false でフェードアウトして隠す。 */
  setLoading(visible: boolean, text?: string): void {
    const loading = this.$('loading');
    if (text) this.setText('loading-text', text);
    if (visible) {
      loading.hidden = false;
      loading.classList.remove('is-done');
    } else {
      loading.classList.add('is-done');
      window.setTimeout(() => {
        loading.hidden = true;
      }, 460);
    }
  }

  fatal(message: string): void {
    this.setText('fatal-message', message);
    this.$('fatal').hidden = false;
  }

  toast(message: string, kind: 'info' | 'error' = 'info'): void {
    const toast = this.$('toast');
    toast.textContent = message;
    toast.classList.toggle('is-error', kind === 'error');
    toast.hidden = false;
    // 次フレームでクラスを付けてアニメーションさせる
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
      this.toastTimer = window.setTimeout(() => {
        toast.hidden = true;
        this.toastTimer = null;
      }, 260);
    }, kind === 'error' ? 5200 : 3200);
  }

  render(state: HudState): void {
    this.setText('stat-distance', formatDistance(state.distanceM));
    this.setText('stat-elapsed', formatDuration(state.elapsedSec));
    this.setText('stat-remaining', formatDistance(state.remainingM));
    this.setHtml('stat-speed', `${formatSpeed(state.speedMps)}<small>km/h</small>`);
    this.setPaceDisplay(state.paceSecPerKm);

    const percent = Math.max(0, Math.min(100, state.progress * 100));
    const fill = this.$('progress-fill');
    const thumb = this.$('progress-thumb');
    fill.style.width = `${percent}%`;
    thumb.style.left = `${percent}%`;
    this.$('progress').setAttribute('aria-valuenow', percent.toFixed(1));

    if (state.status !== this.lastStatus) {
      this.applyStatus(state.status);
      this.lastStatus = state.status;
    }

    if (state.status === 'finished') {
      this.$('progress').setAttribute('aria-valuenow', '100');
    }
  }

  setPace(paceSecPerKm: number): void {
    this.lastPace = paceSecPerKm;
    this.setPaceDisplay(paceSecPerKm);
    this.syncPaceInput(paceSecPerKm);
  }

  setNight(night: boolean): void {
    this.setText('daynight-icon', night ? '☾' : '☀');
    this.$('btn-daynight').title = night ? '昼に切り替える (N)' : '夜に切り替える (N)';
  }

  setHudVisible(visible: boolean): void {
    document.getElementById('app')?.classList.toggle('hud-hidden', !visible);
    this.$('btn-show-hud').hidden = visible;
  }

  setExaggerationHint(speedMps: number): void {
    const lines = document.getElementById('speed-lines');
    if (!lines) return;
    const on = this.settings.exaggeration && speedMps > 4.4;
    lines.classList.toggle('is-on', on);
    lines.style.opacity = on ? '0.85' : '0';
  }

  getSettings(): UiSettings {
    return { ...this.settings };
  }

  /** 比較モードの読み込み状態を表示する。 */
  setActualStatus(text: string, state: 'empty' | 'ready' | 'error' = 'empty'): void {
    const status = this.$('actual-status');
    status.textContent = text;
    status.classList.toggle('is-ready', state === 'ready');
    status.classList.toggle('is-error', state === 'error');
    (this.$('btn-compare') as HTMLButtonElement).disabled = state !== 'ready';
  }

  /** 比較結果をモーダルに表示する。 */
  showComparison(comparison: RunComparison): void {
    const modal = this.$('compare');
    const summary = this.$('compare-summary');
    summary.replaceChildren();

    const direction = comparison.averageDeltaSecPerKm;
    const tone = direction < -1 ? 'ahead' : direction > 1 ? 'behind' : 'even';
    const chip = (label: string, value: string, kind?: 'ahead' | 'behind' | 'even') => {
      const box = document.createElement('div');
      box.className = 'compare-chip';
      if (kind) box.classList.add(`is-${kind}`);
      const dt = document.createElement('span');
      dt.textContent = label;
      const dd = document.createElement('strong');
      dd.textContent = value;
      box.append(dt, dd);
      summary.append(box);
    };
    chip('目標ペース', `${formatPace(comparison.targetPaceSecPerKm)} /km`);
    chip('実測ペース', `${formatPace(Math.round(comparison.actual.averagePaceSecPerKm))} /km`, tone);
    chip('平均差', formatDelta(comparison.averageDeltaSecPerKm), tone);
    chip('ゴール差', formatDelta(comparison.goalDeltaSec), comparison.goalDeltaSec < -1 ? 'ahead' : comparison.goalDeltaSec > 1 ? 'behind' : 'even');
    chip('実測タイム', formatDuration(comparison.actual.durationSec));

    const chart = this.$('compare-chart');
    chart.replaceChildren();
    const maxAbs = Math.max(1, ...comparison.splits.map((split) => Math.abs(split.deltaSec ?? 0)));
    for (const split of comparison.splits) {
      const row = document.createElement('div');
      row.className = 'compare-bar-row';

      const label = document.createElement('span');
      label.className = 'compare-bar-label';
      label.textContent = split.distanceM >= comparison.totalDistanceM - 1 ? 'FINISH' : formatDistance(split.distanceM);

      const track = document.createElement('span');
      track.className = 'compare-bar-track';
      const center = document.createElement('span');
      center.className = 'compare-bar-center';
      track.append(center);

      if (split.deltaSec !== null) {
        const bar = document.createElement('span');
        const behind = split.deltaSec > 0;
        bar.className = `compare-bar ${behind ? 'is-behind' : 'is-ahead'}`;
        const width = Math.max(2, (Math.abs(split.deltaSec) / maxAbs) * 50);
        bar.style.width = `${width}%`;
        if (behind) bar.style.left = '50%';
        else bar.style.right = '50%';
        track.append(bar);
      }

      const value = document.createElement('span');
      value.className = 'compare-bar-value';
      value.textContent = split.deltaSec === null ? '—' : formatDelta(split.deltaSec);
      value.classList.toggle('is-behind', (split.deltaSec ?? 0) > 1);
      value.classList.toggle('is-ahead', (split.deltaSec ?? 0) < -1);

      row.append(label, track, value);
      chart.append(row);
    }

    const rows = this.$('compare-rows');
    rows.replaceChildren();
    for (const split of comparison.splits) {
      const tr = document.createElement('tr');
      const cells: Array<[string, string?]> = [
        [split.distanceM >= comparison.totalDistanceM - 1 ? `ゴール ${formatDistance(split.distanceM)}` : formatDistance(split.distanceM)],
        [formatDuration(split.targetSec)],
        [split.actualSec === null ? '—' : formatDuration(split.actualSec)],
        [split.deltaSec === null ? '—' : formatDelta(split.deltaSec), split.deltaSec !== null && split.deltaSec < -1 ? 'is-ahead' : split.deltaSec !== null && split.deltaSec > 1 ? 'is-behind' : 'is-even'],
      ];
      for (const [text, className] of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        if (className) td.className = className;
        tr.append(td);
      }
      rows.append(tr);
    }

    const note = this.$('compare-note');
    const parts: string[] = [
      `実測「${comparison.actual.name}」と、同じ距離を ${formatPace(comparison.targetPaceSecPerKm)} /km で走った場合の比較です。`,
      'マイナス（緑）は目標より速い、プラス（黄）は遅いことを示します。',
    ];
    if (comparison.actual.missingTimePoints > 0) {
      parts.push(`時刻の無い点が ${comparison.actual.missingTimePoints} 件あったため、前後の時刻から補間しました。`);
    }
    parts.push(...comparison.warnings.filter((warning) => !warning.includes('補間')));
    note.textContent = parts.join(' ');

    modal.hidden = false;
    this.$('btn-close-compare').focus();
  }

  // --------------------------------------------------------------- controls

  private bindControls(): void {
    this.$('btn-play').addEventListener('click', () => this.callbacks.onTogglePlay());
    this.$('btn-reset').addEventListener('click', () => this.callbacks.onReset());
    this.$('btn-back').addEventListener('click', () => this.callbacks.onNudge(-50));
    this.$('btn-fwd').addEventListener('click', () => this.callbacks.onNudge(50));
    this.$('btn-daynight').addEventListener('click', () => this.callbacks.onToggleTimeOfDay());
    this.$('btn-show-hud').addEventListener('click', () => this.setHudVisible(true));
    this.$('btn-sample').addEventListener('click', () => this.callbacks.onSampleCourse());

    const paceForm = this.$('pace-form') as HTMLFormElement;
    const paceInput = this.$('pace-input') as HTMLInputElement;

    const commit = () => {
      const pace = parsePaceInput(paceInput.value);
      if (pace === null) {
        paceForm.classList.add('is-invalid');
        const hint = this.$('pace-hint');
        hint.classList.add('is-error');
        hint.textContent = '3:00〜10:00 の範囲で入力してください';
        return;
      }
      paceForm.classList.remove('is-invalid');
      const hint = this.$('pace-hint');
      hint.classList.remove('is-error');
      hint.textContent = '3:00〜10:00';
      this.callbacks.onPaceChange(pace);
      paceInput.value = formatPace(pace);
      paceInput.blur();
    };

    paceForm.addEventListener('submit', (event) => {
      event.preventDefault();
      commit();
    });
    paceInput.addEventListener('blur', () => {
      if (paceInput.value.trim().length > 0) commit();
    });
    paceInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        paceInput.value = formatPace(this.lastPace > 0 ? this.lastPace : 360);
        paceForm.classList.remove('is-invalid');
        paceInput.blur();
      }
    });
    paceInput.addEventListener('input', () => {
      paceForm.classList.remove('is-invalid');
    });

    const fileInput = this.$('gpx-input') as HTMLInputElement;
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) this.callbacks.onCourseFile(file);
      fileInput.value = '';
    });

    const actualInput = this.$('actual-input') as HTMLInputElement;
    actualInput.addEventListener('change', () => {
      const file = actualInput.files?.[0];
      if (file) this.callbacks.onActualFile(file);
      actualInput.value = '';
    });
    this.$('btn-sample-actual').addEventListener('click', () => this.callbacks.onSampleActual());
    this.$('btn-compare').addEventListener('click', () => this.callbacks.onOpenCompare());
  }

  // ---------------------------------------------------------------- presets

  private buildPresets(): void {
    const container = this.$('presets');
    container.replaceChildren();
    for (const pace of PACE_PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preset';
      button.textContent = formatPace(pace);
      button.dataset.pace = String(pace);
      button.setAttribute('aria-label', `目標ペース ${formatPace(pace)} /km`);
      button.addEventListener('click', () => {
        this.callbacks.onPaceChange(pace);
        this.setPace(pace);
      });
      container.append(button);
    }
  }

  private setPaceDisplay(paceSecPerKm: number): void {
    this.setHtml('stat-pace', `${formatPace(paceSecPerKm)}<small>/km</small>`);
    const presets = this.$('presets').querySelectorAll<HTMLButtonElement>('.preset');
    presets.forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.pace) === paceSecPerKm);
    });
    if (this.lastPace !== paceSecPerKm) {
      this.lastPace = paceSecPerKm;
      this.syncPaceInput(paceSecPerKm);
    }
  }

  private syncPaceInput(paceSecPerKm: number): void {
    const input = this.$('pace-input') as HTMLInputElement;
    if (document.activeElement === input) return;
    if (paceSecPerKm > 0) input.value = formatPace(paceSecPerKm);
  }

  private applyStatus(status: RunStatus): void {
    const playLabel = this.$('play-label');
    const playIcon = this.$('play-icon');
    if (status === 'running') {
      playLabel.textContent = '一時停止';
      playIcon.textContent = '❚❚';
    } else if (status === 'paused') {
      playLabel.textContent = '再開';
      playIcon.textContent = '▶';
    } else if (status === 'finished') {
      playLabel.textContent = 'もう一度';
      playIcon.textContent = '⟲';
    } else {
      playLabel.textContent = '開始';
      playIcon.textContent = '▶';
    }
  }

  // --------------------------------------------------------------- progress

  private bindProgress(): void {
    const progress = this.$('progress');

    const ratioFromEvent = (event: PointerEvent): number => {
      const rect = progress.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    };

    progress.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.dragging = true;
      progress.setPointerCapture(event.pointerId);
      this.callbacks.onSeekRatio(ratioFromEvent(event));
      event.preventDefault();
    });

    progress.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      this.callbacks.onSeekRatio(ratioFromEvent(event));
    });

    const end = (event: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (progress.hasPointerCapture(event.pointerId)) progress.releasePointerCapture(event.pointerId);
    };
    progress.addEventListener('pointerup', end);
    progress.addEventListener('pointercancel', end);

    progress.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') {
        this.callbacks.onNudge(-50);
        event.preventDefault();
      } else if (event.key === 'ArrowRight') {
        this.callbacks.onNudge(50);
        event.preventDefault();
      } else if (event.key === 'Home') {
        this.callbacks.onSeekRatio(0);
        event.preventDefault();
      } else if (event.key === 'End') {
        this.callbacks.onSeekRatio(1);
        event.preventDefault();
      }
    });
  }

  private buildProgressDecorations(course: Course): void {
    const marks = this.$('progress-marks');
    marks.replaceChildren();
    for (const landmark of course.landmarks) {
      const mark = document.createElement('div');
      mark.className = 'progress-mark';
      if (landmark.type === 'start' || landmark.type === 'goal') mark.classList.add('is-mile');
      mark.style.left = `${(landmark.distanceM / course.totalDistanceM) * 100}%`;
      mark.title = landmark.name;
      marks.append(mark);
    }

    const labels = this.$('progress-labels');
    labels.replaceChildren();
    const total = course.totalDistanceM;
    const marksKm: number[] = [0];
    for (let km = 1; km * 1000 < total - 40; km += 1) marksKm.push(km);
    if (total > 0) marksKm.push(total);

    for (const meters of marksKm) {
      const span = document.createElement('span');
      const ratio = total > 0 ? meters / total : 0;
      span.style.left = `${Math.min(100, Math.max(0, ratio * 100))}%`;
      if (ratio > 0.98) span.style.transform = 'translateX(-100%)';
      else if (ratio < 0.02) span.style.transform = 'translateX(0)';
      span.textContent = meters === total && total > 0 ? `FINISH ${formatDistance(total)}` : formatDistance(meters);
      labels.append(span);
    }
  }

  private buildCourseDetail(course: Course): void {
    const detail = this.$('course-detail');
    detail.replaceChildren();

    const dl = document.createElement('dl');
    const add = (label: string, value: string) => {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      dl.append(dt, dd);
    };
    add('名称', course.name);
    add('距離', formatDistance(course.totalDistanceM));
    add('区間数', `${course.runs.length}`);
    add('目印', `${course.landmarks.length}`);
    add('出典', course.source === 'sample' ? 'サンプル' : course.source === 'gpx' ? 'GPX' : '地図');
    detail.append(dl);

    if (course.warnings.length > 0) {
      const warn = document.createElement('p');
      warn.className = 'warn';
      warn.textContent = course.warnings.join(' / ');
      detail.append(warn);
    }
  }

  // --------------------------------------------------------------- settings

  private bindSettingsPanel(): void {
    const panel = this.$('settings');
    const open = () => {
      panel.hidden = false;
      requestAnimationFrame(() => panel.classList.add('is-open'));
      this.$('btn-settings').setAttribute('aria-expanded', 'true');
    };
    const close = () => {
      panel.classList.remove('is-open');
      this.$('btn-settings').setAttribute('aria-expanded', 'false');
      window.setTimeout(() => {
        if (!panel.classList.contains('is-open')) panel.hidden = true;
      }, 280);
    };

    this.$('btn-settings').addEventListener('click', () => {
      if (panel.classList.contains('is-open')) close();
      else open();
    });
    this.$('btn-close-settings').addEventListener('click', close);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && panel.classList.contains('is-open')) close();
    });

    const bob = this.$('opt-bob') as HTMLInputElement;
    const exaggeration = this.$('opt-exaggeration') as HTMLInputElement;
    const fov = this.$('opt-fov') as HTMLInputElement;

    const emit = () => {
      this.settings = {
        bob: bob.checked,
        exaggeration: exaggeration.checked,
        fov: Number(fov.value),
      };
      this.setText('fov-value', fov.value);
      this.saveSettings();
      this.callbacks.onSettingsChange(this.getSettings());
    };

    bob.addEventListener('change', emit);
    exaggeration.addEventListener('change', emit);
    fov.addEventListener('input', () => {
      this.setText('fov-value', fov.value);
    });
    fov.addEventListener('change', emit);

    this.applySettingsToInputs();
  }

  private applySettingsToInputs(): void {
    const bob = this.$('opt-bob') as HTMLInputElement;
    const exaggeration = this.$('opt-exaggeration') as HTMLInputElement;
    const fov = this.$('opt-fov') as HTMLInputElement;
    bob.checked = this.settings.bob;
    exaggeration.checked = this.settings.exaggeration;
    fov.value = String(this.settings.fov);
    this.setText('fov-value', String(this.settings.fov));
  }

  private loadSettings(): UiSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { bob: true, exaggeration: false, fov: 68 };
      const parsed = JSON.parse(raw) as Partial<UiSettings>;
      return {
        bob: typeof parsed.bob === 'boolean' ? parsed.bob : true,
        exaggeration: typeof parsed.exaggeration === 'boolean' ? parsed.exaggeration : false,
        fov:
          typeof parsed.fov === 'number' && parsed.fov >= 50 && parsed.fov <= 100 ? parsed.fov : 68,
      };
    } catch {
      return { bob: true, exaggeration: false, fov: 68 };
    }
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // ストレージが使えない環境では既定値のまま動かす
    }
  }

  // ------------------------------------------------------------------- help

  private bindHelp(): void {
    const modal = this.$('help');
    const open = () => {
      modal.hidden = false;
      this.$('btn-close-help').focus();
    };
    const close = () => {
      modal.hidden = true;
      this.$('btn-help').focus();
    };

    this.$('btn-help').addEventListener('click', open);
    this.$('btn-close-help').addEventListener('click', close);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden) close();
    });
  }

  // ----------------------------------------------------------------- compare

  private bindCompare(): void {
    const modal = this.$('compare');
    const close = () => {
      modal.hidden = true;
    };
    this.$('btn-close-compare').addEventListener('click', close);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden) close();
    });
  }

  // -------------------------------------------------------------------- map

  private bindMap(): void {
    const modal = this.$('map');
    this.$('btn-map').addEventListener('click', () => this.callbacks.onOpenMap());
    this.$('btn-close-map').addEventListener('click', () => this.closeMap());
    modal.addEventListener('click', (event) => {
      if (event.target === modal) this.closeMap();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden) this.closeMap();
    });
  }

  closeMap(): void {
    this.$('map').hidden = true;
  }

  closeSettings(): void {
    this.$('btn-close-settings').click();
  }

  // ------------------------------------------------------------------- drop

  private bindDropZone(): void {
    const overlay = this.$('drop-overlay');
    let depth = 0;

    window.addEventListener('dragenter', (event) => {
      if (!hasFiles(event)) return;
      depth += 1;
      overlay.hidden = false;
    });
    window.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
    });
    window.addEventListener('dragleave', (event) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) overlay.hidden = true;
    });
    window.addEventListener('drop', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      overlay.hidden = true;
      const file = event.dataTransfer?.files?.[0];
      if (file) this.callbacks.onCourseFile(file);
    });
  }

  // ------------------------------------------------------------------ utils

  private setText(id: string, text: string): void {
    const element = document.getElementById(id);
    if (element && element.textContent !== text) element.textContent = text;
  }

  private setHtml(id: string, html: string): void {
    const element = document.getElementById(id);
    if (element && element.innerHTML !== html) element.innerHTML = html;
  }
}

function hasFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

/** 秒差を「+1:23」「−0:08」の形にする（0 付近は ±0:00）。 */
function formatDelta(seconds: number): string {
  if (!Number.isFinite(seconds) || Math.abs(seconds) < 0.5) return '±0:00';
  const sign = seconds < 0 ? '−' : '+';
  const total = Math.round(Math.abs(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${sign}${minutes}:${String(rest).padStart(2, '0')}`;
}
