/**
 * ペース（秒/km）まわりの計算と表示整形。
 * UI とエンジンの双方から利用する純粋関数のみを置く。
 */

export const MIN_PACE_SEC = 180; // 3:00/km
export const MAX_PACE_SEC = 600; // 10:00/km
export const DEFAULT_PACE_SEC = 360; // 6:00/km

/** 仕様書で定義されたプリセット。 */
export const PACE_PRESETS: readonly number[] = [180, 240, 300, 340, 360, 390, 420];

export const MIN_PACE_LABEL = '3:00';
export const MAX_PACE_LABEL = '10:00';

/** p 秒/km → v m/s。 */
export function paceToSpeedMps(secPerKm: number): number {
  return 1000 / secPerKm;
}

/** v m/s → p 秒/km。 */
export function speedMpsToPace(mps: number): number {
  return 1000 / mps;
}

export function clampPace(secPerKm: number): number {
  if (!Number.isFinite(secPerKm)) return DEFAULT_PACE_SEC;
  return Math.min(MAX_PACE_SEC, Math.max(MIN_PACE_SEC, secPerKm));
}

/** 小数秒を四捨五入し、1秒単位の整数へ丸める。 */
export function roundPace(secPerKm: number): number {
  return Math.round(clampPace(secPerKm));
}

/** 360 → "6:00"、299.6 → "5:00"。 */
export function formatPace(secPerKm: number): string {
  const total = roundPace(secPerKm);
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

/** 360 → "6分00秒"（読み上げ・詳細表示向け）。 */
export function formatPaceLong(secPerKm: number): string {
  const total = roundPace(secPerKm);
  return `${Math.floor(total / 60)}分${(total % 60).toString().padStart(2, '0')}秒`;
}

/**
 * "6:00" / "06：00" / "360"（秒）を受け取り、秒/km を返す。
 * 構文不正・範囲外（3:00〜10:00）は null。
 */
export function parsePaceInput(raw: string): number | null {
  const text = raw
    .trim()
    .replace(/[：]/g, ':')
    .replace(/\s+/g, '')
    .replace(/[／/]km$/i, '')
    .replace(/分/g, ':')
    .replace(/秒/g, '');
  if (!text) return null;

  let seconds: number;
  if (/^\d+$/.test(text)) {
    seconds = Number(text);
  } else {
    const match = /^(\d{1,2}):(\d{1,2})$/.exec(text);
    if (!match) return null;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    if (sec > 59) return null;
    seconds = min * 60 + sec;
  }

  if (!Number.isFinite(seconds)) return null;
  if (seconds < MIN_PACE_SEC || seconds > MAX_PACE_SEC) return null;
  return Math.round(seconds);
}

/** 342 → "5:42"。小数は切り捨て（経過時間用）。 */
export function formatDuration(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds + 1e-9));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** 距離表示。1km 未満は 1m 刻み、以上は小数2桁の km。 */
export function formatDistance(meters: number): string {
  const rounded = Math.round(Math.max(0, meters));
  if (rounded < 1000) {
    return `${rounded} m`;
  }
  return `${(Math.max(0, meters) / 1000).toFixed(2)} km`;
}

/** 時速 (km/h)。小数1桁。 */
export function formatSpeed(mps: number): string {
  return (mps * 3.6).toFixed(1);
}

/** 残り時間の目安（現在ペースで残距離を割った値）。 */
export function estimateRemainingSeconds(remainingM: number, secPerKm: number): number {
  return (Math.max(0, remainingM) / 1000) * secPerKm;
}
