/**
 * コース（GPX / サンプル）の正規化、距離計算、位置補間。
 * 1単位 = 1m。地理座標は基準点まわりの局所平面へ投影する。
 */

import { haversine, isValidLat, isValidLon, LocalProjection, type GeoPoint } from './geo';

export type LandmarkType = 'start' | 'goal' | 'bridge' | 'shinkansen' | 'park' | 'kilometer';

export interface Landmark {
  /** コース全長に対する距離 (m)。 */
  distanceM: number;
  type: LandmarkType;
  name: string;
  /** 川側（走路の左）か、外側（右）か。描画の目印用。 */
  side?: 'river' | 'land';
}

export interface CoursePoint {
  lat: number;
  lon: number;
  x: number;
  z: number;
  /** 標高 (m)。欠損時は 0。 */
  elevation: number;
  /** 同一区間（run）内の始点からの距離 (m)。 */
  distanceM: number;
}

export interface CourseRun {
  points: CoursePoint[];
  /** コース全体での開始距離 (m)。 */
  startM: number;
  /** コース全体での終了距離 (m)。 */
  endM: number;
}

export interface CourseBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Course {
  id: string;
  name: string;
  source: 'sample' | 'gpx' | 'map';
  origin: GeoPoint;
  runs: CourseRun[];
  /** 全 run の点を連結したもの（距離は run 内基準）。描画用。 */
  points: CoursePoint[];
  totalDistanceM: number;
  landmarks: Landmark[];
  bounds: CourseBounds;
  warnings: string[];
  /** 景観モード。riverside は多摩川河川敷風、generic は汎用の河川敷風。 */
  environment: 'riverside' | 'generic';
}

export interface Pose {
  x: number;
  z: number;
  /** 走路面の高さ (m)。 */
  y: number;
  /** 進行方向の単位ベクトル（XZ）。 */
  fx: number;
  fz: number;
  headingRad: number;
  distanceM: number;
  runIndex: number;
}

export interface RawPoint {
  lat: number;
  lon: number;
  ele?: number;
}

export interface BuildCourseInput {
  id: string;
  name: string;
  source: 'sample' | 'gpx' | 'map';
  runs: RawPoint[][];
  landmarks?: Array<Omit<Landmark, 'distanceM'> & { distanceM: number }>;
  warnings?: string[];
  environment?: 'riverside' | 'generic';
}

const MIN_POINT_SPACING_M = 0.3;
const ELEVATION_SMOOTHING_WINDOW = 5;

/** 連続する同一・近接点を除去する。標高の有無は残した点に対応して返す。 */
function normalizePoints(
  raw: RawPoint[],
  warnings: string[],
): { points: CoursePoint[]; hasElevation: boolean[] } {
  const kept: RawPoint[] = [];
  const hasElevation: boolean[] = [];
  let invalid = 0;
  let duplicates = 0;

  for (const point of raw) {
    if (!isValidLat(point.lat) || !isValidLon(point.lon)) {
      invalid++;
      continue;
    }
    const previous = kept[kept.length - 1];
    if (previous && haversine(previous, point) < MIN_POINT_SPACING_M) {
      // 重複点は捨てる。標高だけ後続点で補完することはしない。
      duplicates++;
      continue;
    }
    kept.push(point);
    hasElevation.push(Number.isFinite(point.ele ?? NaN));
  }

  if (invalid > 0) warnings.push(`不正な座標の点を ${invalid} 件除外しました`);
  if (duplicates > 0) warnings.push(`重複した点を ${duplicates} 件除外しました`);

  return {
    points: kept.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      x: 0,
      z: 0,
      elevation: Number.isFinite(p.ele ?? NaN) ? (p.ele as number) : 0,
      distanceM: 0,
    })),
    hasElevation,
  };
}

function smoothElevations(points: CoursePoint[], hasElevation: boolean[]): void {
  if (points.length === 0) return;
  const half = Math.floor(ELEVATION_SMOOTHING_WINDOW / 2);
  const source = points.map((p) => p.elevation);
  for (let i = 0; i < points.length; i++) {
    if (!hasElevation[i]) continue;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(points.length - 1, i + half); j++) {
      if (!hasElevation[j]) continue;
      sum += source[j] ?? 0;
      count++;
    }
    if (count > 0) points[i]!.elevation = sum / count;
  }
}

/**
 * 生の緯度経度列から Course を構築する。
 * 5m 未満の区間は捨て、全長が 20m 未満なら例外を投げる。
 */
export function buildCourse(input: BuildCourseInput): Course {
  const warnings = [...(input.warnings ?? [])];
  const firstPoint = input.runs.flat().find((p) => isValidLat(p.lat) && isValidLon(p.lon));
  if (!firstPoint) {
    throw new Error('有効な座標がありません');
  }

  const projection = new LocalProjection(firstPoint.lat, firstPoint.lon);
  const runs: CourseRun[] = [];
  const allPoints: CoursePoint[] = [];
  let offset = 0;

  for (const rawRun of input.runs) {
    const normalized = normalizePoints(rawRun, warnings);
    const points = normalized.points;
    if (points.length < 2) continue;

    let distance = 0;
    for (let i = 0; i < points.length; i++) {
      const point = points[i]!;
      const projected = projection.project(point.lat, point.lon);
      point.x = projected.x;
      point.z = projected.z;
      if (i > 0) {
        const previous = points[i - 1]!;
        distance += Math.hypot(point.x - previous.x, point.z - previous.z);
      }
      point.distanceM = distance;
    }

    const runHasElevation = normalized.hasElevation.some(Boolean);
    if (runHasElevation) {
      smoothElevations(points, normalized.hasElevation);
    } else {
      for (const point of points) point.elevation = 0;
    }

    const run: CourseRun = { points, startM: offset, endM: offset + distance };
    if (distance < 5) {
      warnings.push('5m 未満の区間をスキップしました');
      continue;
    }
    runs.push(run);
    allPoints.push(...points);
    offset += distance;
  }

  if (runs.length === 0 || offset < 20) {
    throw new Error('コース距離が短すぎます（20m 以上必要）');
  }

  const landmarks: Landmark[] = (input.landmarks ?? [])
    .map((l) => ({
      ...l,
      distanceM: Math.min(offset, Math.max(0, l.distanceM)),
    }))
    .sort((a, b) => a.distanceM - b.distanceM);

  if (!landmarks.some((l) => l.type === 'start')) {
    landmarks.unshift({ distanceM: 0, type: 'start', name: 'スタート' });
  }
  if (!landmarks.some((l) => l.type === 'goal')) {
    landmarks.push({ distanceM: offset, type: 'goal', name: 'ゴール' });
  }

  const xs = allPoints.map((p) => p.x);
  const zs = allPoints.map((p) => p.z);

  return {
    id: input.id,
    name: input.name,
    source: input.source,
    origin: { lat: projection.lat0, lon: projection.lon0 },
    runs,
    points: allPoints,
    totalDistanceM: offset,
    landmarks,
    bounds: {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    },
    warnings,
    environment: input.environment ?? 'generic',
  };
}

function findRun(course: Course, distanceM: number): { run: CourseRun; index: number } {
  const d = Math.min(course.totalDistanceM, Math.max(0, distanceM));
  let index = 0;
  for (let i = 0; i < course.runs.length; i++) {
    // 区間の境界は次の区間に属させる（1e-9 は浮動小数の許容差）。
    if (d >= course.runs[i]!.startM - 1e-9) index = i;
  }
  return { run: course.runs[index]!, index };
}

function segmentForward(points: CoursePoint[], index: number): { fx: number; fz: number } {
  const from = points[Math.max(0, index)];
  const to = points[Math.min(points.length - 1, index + 1)];
  if (from && to && (from.x !== to.x || from.z !== to.z)) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    return { fx: (to.x - from.x) / length, fz: (to.z - from.z) / length };
  }
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length > 0) return { fx: (b.x - a.x) / length, fz: (b.z - a.z) / length };
  }
  return { fx: 0, fz: -1 };
}

/** コース上の距離から姿勢（位置・向き）を返す。範囲外は両端へ丸める。 */
export function poseAt(course: Course, distanceM: number): Pose {
  const clamped = Math.min(course.totalDistanceM, Math.max(0, distanceM));
  const { run, index: runIndex } = findRun(course, clamped);
  const local = clamped - run.startM;
  const points = run.points;

  // local 以下の最後の点を二分探索
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (points[mid]!.distanceM <= local) low = mid;
    else high = mid - 1;
  }
  const a = points[low]!;
  const b = points[Math.min(points.length - 1, low + 1)]!;
  const segmentLength = b.distanceM - a.distanceM;
  const t = segmentLength > 0 ? Math.min(1, Math.max(0, (local - a.distanceM) / segmentLength)) : 0;

  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  const y = a.elevation + (b.elevation - a.elevation) * t;
  const { fx, fz } = segmentForward(points, low);

  return {
    x,
    z,
    y,
    fx,
    fz,
    headingRad: Math.atan2(fx, fz),
    distanceM: clamped,
    runIndex,
  };
}

/** 描画用に一定間隔で再サンプリングする。run の境界は別要素として返す。 */
export function resampleCourse(
  course: Course,
  stepM = 4,
): Array<Pose & { runIndex: number }> {
  const result: Array<Pose & { runIndex: number }> = [];
  course.runs.forEach((run, index) => {
    const length = run.endM - run.startM;
    const steps = Math.max(1, Math.ceil(length / stepM));
    for (let i = 0; i <= steps; i++) {
      const d = run.startM + (length * i) / steps;
      const pose = poseAt(course, d);
      result.push({ ...pose, runIndex: index });
    }
  });
  return result;
}

/** ランドマークのうち、指定種別のものを距離順に返す。 */
export function landmarksOfType(course: Course, type: LandmarkType): Landmark[] {
  return course.landmarks.filter((l) => l.type === type);
}
