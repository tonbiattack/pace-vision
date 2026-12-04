import { describe, expect, it } from 'vitest';
import { buildCourse, poseAt, resampleCourse } from '../src/core/course';
import { buildSampleCourse } from '../src/core/sample';

const M_PER_DEG_LAT = 111_194.9266;
const M_PER_DEG_LON_AT_35 = M_PER_DEG_LAT * Math.cos((35 * Math.PI) / 180);

function straightEastRun(lengthM: number, startLat = 35, startLon = 139) {
  const points = [];
  for (let i = 0; i <= Math.ceil(lengthM / 10); i++) {
    points.push({ lat: startLat, lon: startLon + (i * 10) / M_PER_DEG_LON_AT_35 });
  }
  return points;
}

describe('Course の構築と補間', () => {
  it('直線 1km の距離を計算する', () => {
    const course = buildCourse({
      id: 't',
      name: 'test',
      source: 'gpx',
      runs: [straightEastRun(1000)],
    });
    expect(course.totalDistanceM).toBeCloseTo(1000, 0);
    expect(course.runs).toHaveLength(1);
    expect(course.landmarks.some((l) => l.type === 'start')).toBe(true);
    expect(course.landmarks.some((l) => l.type === 'goal')).toBe(true);
  });

  it('距離から位置を補間し、両端で丸める', () => {
    const course = buildCourse({
      id: 't',
      name: 'test',
      source: 'gpx',
      runs: [straightEastRun(1000)],
    });
    const start = poseAt(course, -100);
    const mid = poseAt(course, 500);
    const end = poseAt(course, 5000);

    expect(start.distanceM).toBe(0);
    expect(mid.x - start.x).toBeCloseTo(500, 0);
    expect(Math.abs(mid.z - start.z)).toBeLessThan(0.5);
    expect(end.distanceM).toBe(course.totalDistanceM);
    expect(mid.fx).toBeCloseTo(1, 2);
  });

  it('複数区間は接続せず、合計距離は各区間の和', () => {
    const course = buildCourse({
      id: 't',
      name: 'test',
      source: 'gpx',
      runs: [straightEastRun(100), straightEastRun(100, 35.05)],
    });
    expect(course.runs).toHaveLength(2);
    expect(course.totalDistanceM).toBeCloseTo(200, 0);
    const boundary = poseAt(course, course.runs[1]!.startM);
    expect(boundary.runIndex).toBe(1);
    expect(boundary.distanceM).toBeCloseTo(course.runs[1]!.startM, 9);
  });

  it('5m 未満の区間は落とす', () => {
    const tiny = [
      { lat: 35, lon: 139 },
      { lat: 35, lon: 139 + 1 / M_PER_DEG_LON_AT_35 },
    ];
    const course = buildCourse({
      id: 't',
      name: 'test',
      source: 'gpx',
      runs: [straightEastRun(100), tiny],
    });
    expect(course.runs).toHaveLength(1);
    expect(course.warnings.some((w) => w.includes('5m'))).toBe(true);
  });

  it('20m 未満のコースは例外', () => {
    expect(() =>
      buildCourse({ id: 't', name: 'test', source: 'gpx', runs: [straightEastRun(5)] }),
    ).toThrow(/短すぎ/);
  });

  it('再サンプリングは 4m 間隔で全長を覆う', () => {
    const course = buildCourse({
      id: 't',
      name: 'test',
      source: 'gpx',
      runs: [straightEastRun(1000)],
    });
    const samples = resampleCourse(course, 4);
    expect(samples.length).toBeGreaterThan(240);
    expect(samples[samples.length - 1]!.distanceM).toBeCloseTo(course.totalDistanceM, 6);
  });
});

describe('サンプルコース（多摩川河川敷）', () => {
  const course = buildSampleCourse();

  it('2〜3.5km の現実的な距離になる', () => {
    expect(course.totalDistanceM).toBeGreaterThan(2000);
    expect(course.totalDistanceM).toBeLessThan(3500);
  });

  it('主要ランドマークが距離順に並び、範囲内にある', () => {
    const names = course.landmarks.map((l) => l.name);
    expect(names).toContain('ガス橋');
    expect(names).toContain('丸子橋');
    expect(names.some((n) => n.includes('新幹線'))).toBe(true);

    const sorted = [...course.landmarks].sort((a, b) => a.distanceM - b.distanceM);
    expect(course.landmarks).toEqual(sorted);
    for (const landmark of course.landmarks) {
      expect(landmark.distanceM).toBeGreaterThanOrEqual(0);
      expect(landmark.distanceM).toBeLessThanOrEqual(course.totalDistanceM);
    }
  });

  it('新幹線橋梁はゴール（丸子橋）の手前にある', () => {
    const shinkansen = course.landmarks.find((l) => l.type === 'shinkansen');
    const goal = course.landmarks.find((l) => l.type === 'goal');
    expect(shinkansen).toBeDefined();
    expect(goal).toBeDefined();
    expect(goal!.distanceM - shinkansen!.distanceM).toBeGreaterThan(100);
    expect(goal!.distanceM - shinkansen!.distanceM).toBeLessThan(400);
  });

  it('歩行可能な点列を持ち、標高は平坦（河川敷）', () => {
    expect(course.points.length).toBeGreaterThan(400);
    expect(course.points.every((p) => p.elevation === 0)).toBe(true);
  });
});
