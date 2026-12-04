/**
 * ペース・距離・経過時間のシミュレーションエンジン。
 * 描画や DOM に依存しない純粋な状態機械で、フレーム数に依存せず距離を積分する。
 */

import { clamp, clamp01 } from './geo';
import { clampPace, DEFAULT_PACE_SEC, paceToSpeedMps } from './pace';

export type RunStatus = 'ready' | 'running' | 'paused' | 'finished';

export interface EngineSnapshot {
  status: RunStatus;
  /** 目標ペース（秒/km）。 */
  paceSecPerKm: number;
  /** コース上の現在距離 (m)。 */
  distanceM: number;
  /** 走行時間 (s)。一時停止中は増えない。 */
  elapsedSec: number;
  /** コース全長 (m)。 */
  totalDistanceM: number;
  remainingM: number;
  /** 現在の速度 (m/s)。目標ペースから算出。 */
  speedMps: number;
  progress: number;
}

export interface PaceEngineOptions {
  paceSecPerKm?: number;
  totalDistanceM: number;
}

export class PaceEngine {
  readonly totalDistanceM: number;

  private _status: RunStatus = 'ready';
  private _paceSecPerKm: number;
  private _distanceM = 0;
  private _elapsedSec = 0;

  constructor(options: PaceEngineOptions) {
    if (!Number.isFinite(options.totalDistanceM) || options.totalDistanceM <= 0) {
      throw new RangeError('totalDistanceM must be a positive finite number');
    }
    this.totalDistanceM = options.totalDistanceM;
    this._paceSecPerKm = clampPace(options.paceSecPerKm ?? DEFAULT_PACE_SEC);
  }

  get status(): RunStatus {
    return this._status;
  }

  get paceSecPerKm(): number {
    return this._paceSecPerKm;
  }

  get distanceM(): number {
    return this._distanceM;
  }

  get elapsedSec(): number {
    return this._elapsedSec;
  }

  get speedMps(): number {
    return paceToSpeedMps(this._paceSecPerKm);
  }

  get remainingM(): number {
    return Math.max(0, this.totalDistanceM - this._distanceM);
  }

  get progress(): number {
    return clamp01(this._distanceM / this.totalDistanceM);
  }

  get isActive(): boolean {
    return this._status === 'running';
  }

  /** 目標ペースを変更する。距離・経過時間は変化させない。 */
  setPace(secPerKm: number): number {
    this._paceSecPerKm = clampPace(secPerKm);
    return this._paceSecPerKm;
  }

  /** 開始。一時停止中なら再開、完走後ならリセットして再スタート。 */
  start(): void {
    if (this._status === 'finished') {
      this.reset();
    }
    if (this._status === 'ready' || this._status === 'paused') {
      this._status = 'running';
    }
  }

  pause(): void {
    if (this._status === 'running') {
      this._status = 'paused';
    }
  }

  resume(): void {
    if (this._status === 'paused') {
      this._status = 'running';
    }
  }

  reset(): void {
    this._status = 'ready';
    this._distanceM = 0;
    this._elapsedSec = 0;
  }

  /**
   * 指定距離へ移動する。経過時間は現在ペースで走った場合の値に再計算する。
   * 走行中に呼べばその地点から走行を継続し、完走後／ready で途中へ移動すれば一時停止になる。
   */
  seek(distanceM: number): void {
    const target = clamp(Number.isFinite(distanceM) ? distanceM : 0, 0, this.totalDistanceM);
    this._distanceM = target;
    this._elapsedSec = target / this.speedMps;

    if (target >= this.totalDistanceM) {
      this._status = 'finished';
      return;
    }
    if (this._status === 'finished') {
      this._status = 'paused';
    } else if (this._status === 'ready' && target > 0) {
      this._status = 'paused';
    }
  }

  /**
   * dt 秒だけ進める。running 以外では何もしない。
   * 終端を超える場合は、残距離を走り切るまでの時間だけ経過時間へ加算して停止する。
   */
  tick(dtSeconds: number): void {
    if (this._status !== 'running') return;
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;

    const speed = this.speedMps;
    const travel = speed * dtSeconds;

    // 浮動小数の累積で終端直前に止まらないよう、1e-9 m の許容差で完走とみなす。
    if (this._distanceM + travel >= this.totalDistanceM - 1e-9) {
      const remaining = Math.max(0, this.totalDistanceM - this._distanceM);
      this._elapsedSec += remaining / speed;
      this._distanceM = this.totalDistanceM;
      this._status = 'finished';
      return;
    }

    this._distanceM += travel;
    this._elapsedSec += dtSeconds;
  }

  /** UI へ渡す不変スナップショット。 */
  snapshot(): EngineSnapshot {
    return {
      status: this._status,
      paceSecPerKm: this._paceSecPerKm,
      distanceM: this._distanceM,
      elapsedSec: this._elapsedSec,
      totalDistanceM: this.totalDistanceM,
      remainingM: this.remainingM,
      speedMps: this.speedMps,
      progress: this.progress,
    };
  }
}
