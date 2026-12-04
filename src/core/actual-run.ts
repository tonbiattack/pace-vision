/**
 * タイムスタンプ付き GPX（実測走行）の解析と、目標ペースとの比較。
 *
 * - 時刻はブラウザ内で完結し、外部へ送信しない
 * - 一部の点に時刻が無い場合は、前後の時刻から線形補間する
 * - 時刻が逆行する点は除外して警告する
 */

import { LocalProjection } from './geo';

export const MAX_ACTUAL_POINTS = 100_000;

export interface ActualRunPoint {
  distanceM: number;
  timeSec: number;
}

export interface ActualRun {
  name: string;
  points: ActualRunPoint[];
  totalDistanceM: number;
  durationSec: number;
  averagePaceSecPerKm: number;
  missingTimePoints: number;
  warnings: string[];
}

export interface ActualRunParseResult {
  run: ActualRun | null;
  error: string | null;
}

export interface ParseActualOptions {
  fileName?: string;
  maxPoints?: number;
}

export interface SplitComparison {
  distanceM: number;
  targetSec: number;
  actualSec: number | null;
  deltaSec: number | null;
  actualPaceSecPerKm: number | null;
}

export interface RunComparison {
  actual: ActualRun;
  targetPaceSecPerKm: number;
  totalDistanceM: number;
  goalDeltaSec: number;
  averageDeltaSecPerKm: number;
  splits: SplitComparison[];
  warnings: string[];
}

interface RawTimedPoint {
  lat: number;
  lon: number;
  timeSec: number | null;
}

function readAttribute(attributes: string, name: string): number {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(attributes);
  return Number((match?.[1] ?? match?.[2] ?? '').trim());
}

function readTag(inner: string, tag: string): string | null {
  const pattern = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${tag}>\\s*([^<]*?)\\s*<\\/(?:[A-Za-z_][\\w.-]*:)?${tag}>`, 'i');
  const match = pattern.exec(inner);
  return match?.[1]?.trim() ?? null;
}

/** コース名を GPX から読む（無ければファイル名）。 */
function readName(xml: string): string | null {
  const match = /<name>\s*([\s\S]*?)\s*<\/name>/i.exec(xml);
  if (match?.[1] === undefined) return null;
  const name = match[1].replace(/&amp;/g, '&').trim().slice(0, 80);
  return name.length > 0 ? name : null;
}

function parseTimedPoints(xml: string, maxPoints: number): RawTimedPoint[] {
  const pattern =
    /<(?:[A-Za-z_][\w.-]*:)?(?:trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?(?:trkpt|rtept)>)/g;
  const points: RawTimedPoint[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    const attributes = match[1] ?? '';
    const inner = match[2] ?? '';
    const lat = readAttribute(attributes, 'lat');
    const lon = readAttribute(attributes, 'lon');
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      continue;
    }
    const timeText = readTag(inner, 'time');
    let timeSec: number | null = null;
    if (timeText) {
      const parsed = Date.parse(timeText);
      if (Number.isFinite(parsed)) timeSec = parsed / 1000;
    }
    points.push({ lat, lon, timeSec });
    if (points.length > maxPoints) {
      throw new Error(`トラックポイントが上限（${maxPoints.toLocaleString('ja-JP')}点）を超えています`);
    }
  }
  return points;
}

/**
 * 実測 GPX を解析して、距離と時刻の系列を作る。
 * 失敗時は run=null と日本語の error を返す（例外は投げない）。
 */
export function parseActualRun(text: string, options: ParseActualOptions = {}): ActualRunParseResult {
  const maxPoints = options.maxPoints ?? MAX_ACTUAL_POINTS;
  const warnings: string[] = [];

  if (!text.trim()) return { run: null, error: 'ファイルが空です' };
  const xml = text.replace(/<!--[\s\S]*?-->/g, '');
  if (!/<gpx\b/i.test(xml)) {
    return { run: null, error: 'GPX ファイルとして認識できません（<gpx> 要素がありません）' };
  }

  let raw: RawTimedPoint[];
  try {
    raw = parseTimedPoints(xml, maxPoints);
  } catch (error) {
    return { run: null, error: error instanceof Error ? error.message : 'GPX の解析に失敗しました' };
  }
  if (raw.length < 2) {
    return { run: null, error: 'トラックポイント（<trkpt>）が 2 点以上必要です' };
  }

  const timed = raw.filter((p) => p.timeSec !== null) as Array<Required<RawTimedPoint>>;
  const missingTimePoints = raw.length - timed.length;
  if (timed.length < 2) {
    return {
      run: null,
      error: '時刻データ（<time>）が足りません。タイムスタンプ付きの GPX を選んでください',
    };
  }
  if (missingTimePoints > 0) {
    warnings.push(`時刻の無いトラックポイント ${missingTimePoints} 件を前後の時刻から補間しました`);
  }

  // 距離は全点から積算し、時刻は前後の時刻から補間する。
  const projection = new LocalProjection(raw[0]!.lat, raw[0]!.lon);
  const xy = raw.map((p) => projection.project(p.lat, p.lon));
  const cumulative: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = xy[i - 1]!;
    const b = xy[i]!;
    const step = Math.hypot(b.x - a.x, b.z - a.z);
    cumulative.push(cumulative[i - 1]! + step);
  }

  const timeAt = (index: number): number => raw[index]!.timeSec!;
  const points: ActualRunPoint[] = [];
  let droppedBackwards = 0;
  let lastTime = -Infinity;
  let lastDistance = -1;

  for (let i = 0; i < raw.length; i++) {
    const distanceM = cumulative[i]!;
    if (distanceM - lastDistance < 0.3) continue;
    let timeSec: number;
    if (raw[i]!.timeSec !== null) {
      timeSec = raw[i]!.timeSec!;
    } else {
      // 前後で時刻を持つ点を探して線形補間する。
      let prev = i - 1;
      while (prev >= 0 && raw[prev]!.timeSec === null) prev--;
      let next = i + 1;
      while (next < raw.length && raw[next]!.timeSec === null) next++;
      if (prev < 0 || next >= raw.length) continue;
      const t0 = timeAt(prev);
      const t1 = timeAt(next);
      const d0 = cumulative[prev]!;
      const d1 = cumulative[next]!;
      const ratio = d1 > d0 ? (distanceM - d0) / (d1 - d0) : 0;
      timeSec = t0 + (t1 - t0) * ratio;
    }
    if (timeSec <= lastTime) {
      droppedBackwards++;
      continue;
    }
    points.push({ distanceM, timeSec });
    lastTime = timeSec;
    lastDistance = distanceM;
  }

  if (droppedBackwards > 0) {
    warnings.push(`時刻が逆行するトラックポイント ${droppedBackwards} 件を除外しました`);
  }
  if (points.length < 2) {
    return { run: null, error: '有効な時刻付きトラックポイントが 2 点未満です' };
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const totalDistanceM = last.distanceM - first.distanceM;
  const durationSec = last.timeSec - first.timeSec;
  if (totalDistanceM < 20) {
    return { run: null, error: '走行距離が短すぎます（20m 以上必要）' };
  }
  if (durationSec <= 0) {
    return { run: null, error: '所要時間を計算できません（時刻が同一です）' };
  }

  const normalized = points.map((p) => ({
    distanceM: p.distanceM - first.distanceM,
    timeSec: p.timeSec - first.timeSec,
  }));

  return {
    run: {
      name: readName(xml) ?? options.fileName?.replace(/\.gpx$/i, '') ?? '実測走行',
      points: normalized,
      totalDistanceM,
      durationSec,
      averagePaceSecPerKm: (durationSec / totalDistanceM) * 1000,
      missingTimePoints,
      warnings,
    },
    error: null,
  };
}

/** 指定距離での経過秒を線形補間する（範囲外は null）。 */
export function timeAtDistance(run: ActualRun, distanceM: number): number | null {
  const points = run.points;
  if (points.length === 0) return null;
  if (distanceM < 0 || distanceM > run.totalDistanceM + 1e-6) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.distanceM < distanceM) lo = mid + 1;
    else hi = mid;
  }
  const b = points[lo]!;
  if (b.distanceM <= distanceM) return b.timeSec;
  const a = points[Math.max(0, lo - 1)]!;
  const span = b.distanceM - a.distanceM;
  if (span <= 1e-9) return b.timeSec;
  const ratio = Math.min(1, Math.max(0, (distanceM - a.distanceM) / span));
  return a.timeSec + (b.timeSec - a.timeSec) * ratio;
}

/**
 * 実測走行と一定目標ペースを比較する。
 * 区間は 500m ごと（最終区間はゴール）に区切り、到達時刻の差を返す。
 */
export function compareRun(
  run: ActualRun,
  targetPaceSecPerKm: number,
  courseDistanceM: number,
): RunComparison {
  const warnings: string[] = [...run.warnings];
  const distanceM = Math.min(run.totalDistanceM, Math.max(courseDistanceM, 0));
  if (courseDistanceM > 0 && Math.abs(run.totalDistanceM - courseDistanceM) / courseDistanceM > 0.05) {
    warnings.push(
      `実測の距離（${(run.totalDistanceM / 1000).toFixed(2)}km）がコース（${(
        courseDistanceM / 1000
      ).toFixed(2)}km）と異なります。同じコースの GPX か確認してください`,
    );
  }

  const splits: SplitComparison[] = [];
  const stepM = 500;
  for (let d = stepM; d < distanceM - 1; d += stepM) {
    splits.push(buildSplit(run, targetPaceSecPerKm, d));
  }
  splits.push(buildSplit(run, targetPaceSecPerKm, distanceM));

  const targetGoalSec = (distanceM / 1000) * targetPaceSecPerKm;
  const actualGoalSec = timeAtDistance(run, distanceM);
  const goalDeltaSec = actualGoalSec === null ? 0 : actualGoalSec - targetGoalSec;

  return {
    actual: run,
    targetPaceSecPerKm,
    totalDistanceM: distanceM,
    goalDeltaSec,
    averageDeltaSecPerKm: run.averagePaceSecPerKm - targetPaceSecPerKm,
    splits,
    warnings,
  };
}

function buildSplit(run: ActualRun, targetPaceSecPerKm: number, distanceM: number): SplitComparison {
  const targetSec = (distanceM / 1000) * targetPaceSecPerKm;
  const actualSec = timeAtDistance(run, distanceM);
  const deltaSec = actualSec === null ? null : actualSec - targetSec;
  return {
    distanceM,
    targetSec,
    actualSec,
    deltaSec,
    actualPaceSecPerKm: actualSec === null || distanceM <= 0 ? null : (actualSec / distanceM) * 1000,
  };
}
