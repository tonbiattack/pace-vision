import { describe, expect, it } from 'vitest';
import { buildMapCourse } from '../src/core/map-course';

const BASE = { lat: 35.57, lon: 139.67 };

/** 経度方向に 0.001 度ずつ進む点列（緯度 35.57 で約 90m 間隔）。 */
function linePoints(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    lat: BASE.lat,
    lon: BASE.lon + index * 0.001,
  }));
}

describe('buildMapCourse', () => {
  it('地図の点列から generic のコースを作る', () => {
    const course = buildMapCourse(linePoints(3));
    expect(course.source).toBe('map');
    expect(course.environment).toBe('generic');
    expect(course.name).toBe('地図から選んだコース');
    expect(course.totalDistanceM).toBeGreaterThan(150);
    expect(course.totalDistanceM).toBeLessThan(250);
    expect(course.runs).toHaveLength(1);
    const types = course.landmarks.map((mark) => mark.type);
    expect(types).toContain('start');
    expect(types).toContain('goal');
  });

  it('2 地点未満はエラー', () => {
    expect(() => buildMapCourse([BASE])).toThrow('2 地点以上');
  });

  it('20m 未満の経路はエラー', () => {
    expect(() =>
      buildMapCourse([
        BASE,
        { lat: BASE.lat, lon: BASE.lon + 0.0001 },
      ]),
    ).toThrow('短すぎます');
  });

  it('1km 以上の経路には距離標識を追加する', () => {
    const course = buildMapCourse(linePoints(16)); // 約 1.35km
    const kilometers = course.landmarks.filter((mark) => mark.type === 'kilometer');
    expect(kilometers).toHaveLength(1);
    expect(kilometers[0]!.distanceM).toBe(1000);
    expect(kilometers[0]!.name).toBe('1 km');
  });

  it('短い経路には距離標識を追加しない', () => {
    const course = buildMapCourse(linePoints(3));
    expect(course.landmarks.filter((mark) => mark.type === 'kilometer')).toHaveLength(0);
  });

  it('名前を指定できる', () => {
    const course = buildMapCourse(linePoints(3), { name: '  通勤コース  ' });
    expect(course.name).toBe('通勤コース');
  });

  it('地図由来であることを警告に残す', () => {
    const course = buildMapCourse(linePoints(3));
    expect(course.warnings.some((warning) => warning.includes('地図から作成'))).toBe(true);
  });
});
