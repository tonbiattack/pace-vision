/**
 * サンプルコース: 多摩川河川敷（ガス橋〜丸子橋）。
 *
 * 橋の位置は OpenStreetMap の公開データ（ODbL）を参照し、
 * 河川敷の走路は滑らかな曲線で近似したもの。測量値ではなく、
 * 実在の地形・距離を再現する目的の「モチーフ」である。
 */

import { buildCourse, type Course, type RawPoint } from './course';
import { LocalProjection } from './geo';

/**
 * 走路の制御点（緯度, 経度）。大田区側（左岸）の河川敷を北上する。
 * 0: ガス橋付近、6: 丸子橋東詰。
 */
export const SAMPLE_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [35.5629, 139.6804],
  [35.5666, 139.6792],
  [35.5706, 139.6772],
  [35.5749, 139.6748],
  [35.5791, 139.6722],
  [35.5827, 139.6701],
  [35.5851, 139.6692],
];

function catmullRom(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  p3: readonly [number, number],
  t: number,
): [number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

/** 制御点を Catmull-Rom で補間し、約 5m 間隔の点列にする。 */
export function sampleCoursePoints(stepM = 5): RawPoint[] {
  const projection = new LocalProjection(SAMPLE_ANCHORS[0]![0], SAMPLE_ANCHORS[0]![1]);
  const control = SAMPLE_ANCHORS.map(([lat, lon]) => {
    const { x, z } = projection.project(lat, lon);
    return [x, z] as [number, number];
  });

  const dense: Array<{ x: number; z: number; d: number }> = [];
  let total = 0;
  let previous: [number, number] | null = null;

  for (let i = 0; i < control.length - 1; i++) {
    const p0 = control[Math.max(0, i - 1)]!;
    const p1 = control[i]!;
    const p2 = control[i + 1]!;
    const p3 = control[Math.min(control.length - 1, i + 2)]!;
    const steps = 80;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const [x, z] = catmullRom(p0, p1, p2, p3, t);
      if (previous) {
        total += Math.hypot(x - previous[0], z - previous[1]);
      }
      dense.push({ x, z, d: total });
      previous = [x, z];
    }
  }
  const last = control[control.length - 1]!;
  if (previous) total += Math.hypot(last[0] - previous[0], last[1] - previous[1]);
  dense.push({ x: last[0], z: last[1], d: total });

  // 先頭から stepM ごとに拾う（最後の点は必ず含める）
  const points: RawPoint[] = [];
  let nextDistance = 0;
  for (const point of dense) {
    if (point.d + 1e-6 >= nextDistance) {
      const geo = projection.unproject(point.x, point.z);
      points.push({ lat: Number(geo.lat.toFixed(7)), lon: Number(geo.lon.toFixed(7)) });
      nextDistance += stepM;
    }
  }
  const endGeo = projection.unproject(last[0], last[1]);
  const lastPoint = points[points.length - 1];
  if (
    !lastPoint ||
    Math.abs(lastPoint.lat - endGeo.lat) > 1e-7 ||
    Math.abs(lastPoint.lon - endGeo.lon) > 1e-7
  ) {
    points.push({ lat: Number(endGeo.lat.toFixed(7)), lon: Number(endGeo.lon.toFixed(7)) });
  }
  return points;
}

/** 制御点に最も近いサンプル点の、コース全体での距離を返す。 */
function distanceNearAnchor(course: Course, anchor: readonly [number, number]): number {
  const projection = new LocalProjection(course.origin.lat, course.origin.lon);
  const target = projection.project(anchor[0], anchor[1]);
  let bestGlobal = 0;
  let bestGlobalDistance = Infinity;
  for (const run of course.runs) {
    for (const point of run.points) {
      const d = Math.hypot(point.x - target.x, point.z - target.z);
      if (d < bestGlobalDistance) {
        bestGlobalDistance = d;
        bestGlobal = run.startM + point.distanceM;
      }
    }
  }
  return bestGlobal;
}

export function buildSampleCourse(): Course {
  const points = sampleCoursePoints();
  const base = buildCourse({
    id: 'sample:tama-gasshashi-marukobashi',
    name: '多摩川河川敷（ガス橋〜丸子橋）',
    source: 'sample',
    runs: [points],
    environment: 'riverside',
  });

  const total = base.totalDistanceM;
  const gasBridge = distanceNearAnchor(base, SAMPLE_ANCHORS[0]!);
  const marukoBridge = distanceNearAnchor(base, SAMPLE_ANCHORS[SAMPLE_ANCHORS.length - 1]!);
  const shinkansen = Math.max(0, marukoBridge - 190);

  return buildCourse({
    id: 'sample:tama-gasshashi-marukobashi',
    name: '多摩川河川敷（ガス橋〜丸子橋）',
    source: 'sample',
    runs: [points],
    environment: 'riverside',
    landmarks: [
      { distanceM: gasBridge, type: 'start', name: 'ガス橋スタート' },
      { distanceM: gasBridge, type: 'bridge', name: 'ガス橋' },
      { distanceM: total * 0.32, type: 'park', name: '河川敷グラウンド' },
      { distanceM: shinkansen, type: 'shinkansen', name: '東海道新幹線 多摩川橋梁' },
      { distanceM: marukoBridge, type: 'bridge', name: '丸子橋' },
      { distanceM: marukoBridge, type: 'goal', name: '丸子橋ゴール' },
    ],
  });
}
