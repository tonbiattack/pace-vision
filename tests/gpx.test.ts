import { describe, expect, it } from 'vitest';
import { parseGpx } from '../src/core/gpx';

const M_PER_DEG_LAT = 111_194.9266;

interface Pt {
  lat: number;
  lon: number;
  ele?: number;
}

function gpx(points: Pt[], options: { segments?: number; name?: string } = {}): string {
  const segments = options.segments ?? 1;
  const perSegment = Math.ceil(points.length / segments);
  const chunks: string[] = [];
  for (let s = 0; s < segments; s++) {
    const chunk = points.slice(s * perSegment, (s + 1) * perSegment);
    if (chunk.length === 0) continue;
    const pts = chunk
      .map(
        (p) =>
          `<trkpt lat="${p.lat.toFixed(9)}" lon="${p.lon.toFixed(9)}">${
            p.ele === undefined ? '' : `<ele>${p.ele}</ele>`
          }</trkpt>`,
      )
      .join('\n');
    chunks.push(`<trkseg>\n${pts}\n</trkseg>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${options.name ?? 'テストコース'}</name></metadata>
  <trk><name>${options.name ?? 'テストコース'}</name>
  ${chunks.join('\n')}
  </trk>
</gpx>`;
}

function straightNorth(lengthM: number, stepM = 10, start: Pt = { lat: 35, lon: 139 }): Pt[] {
  const points: Pt[] = [];
  const count = Math.floor(lengthM / stepM);
  for (let i = 0; i <= count; i++) {
    points.push({ lat: start.lat + (i * stepM) / M_PER_DEG_LAT, lon: start.lon });
  }
  return points;
}

describe('GPX の読み込み', () => {
  it('1km の直線コースを 1% 以内の距離で読む', () => {
    const result = parseGpx(gpx(straightNorth(1000)));
    expect(result.error).toBeNull();
    expect(result.course).not.toBeNull();
    expect(result.course!.totalDistanceM).toBeGreaterThanOrEqual(990);
    expect(result.course!.totalDistanceM).toBeLessThanOrEqual(1010);
    expect(result.course!.name).toBe('テストコース');
  });

  it('経度方向（東西）でも距離精度を保つ', () => {
    const lonPerM = 1 / (M_PER_DEG_LAT * Math.cos((35 * Math.PI) / 180));
    const points: Pt[] = [];
    for (let i = 0; i <= 100; i++) points.push({ lat: 35, lon: 139 + i * 10 * lonPerM });
    const result = parseGpx(gpx(points));
    expect(result.course!.totalDistanceM).toBeGreaterThanOrEqual(990);
    expect(result.course!.totalDistanceM).toBeLessThanOrEqual(1010);
  });

  it('標高を読み取り、欠損時は 0 にする', () => {
    const points = straightNorth(200).map((p, i) => ({ ...p, ele: 10 + i }));
    const withEle = parseGpx(gpx(points));
    expect(withEle.course!.points.every((p) => p.elevation > 0)).toBe(true);

    const withoutEle = parseGpx(gpx(straightNorth(200)));
    expect(withoutEle.course!.points.every((p) => p.elevation === 0)).toBe(true);
  });

  it('重複点を除外して距離を水増ししない', () => {
    const points = straightNorth(100);
    const duplicated: Pt[] = [];
    for (const p of points) {
      duplicated.push(p, { lat: p.lat + 1e-9, lon: p.lon + 1e-9 });
    }
    const result = parseGpx(gpx(duplicated));
    expect(result.error).toBeNull();
    expect(result.course!.totalDistanceM).toBeCloseTo(100, 0);
    expect(result.warnings.some((w) => w.includes('重複'))).toBe(true);
  });

  it('不正な緯度経度を除外して警告する', () => {
    const points = straightNorth(100);
    points.splice(3, 0, { lat: 999, lon: 139 });
    const result = parseGpx(gpx(points));
    expect(result.error).toBeNull();
    expect(result.warnings.some((w) => w.includes('不正'))).toBe(true);
    expect(result.course!.totalDistanceM).toBeCloseTo(100, 0);
  });

  it('GPS の飛び（孤立した遠方点）を除外する', () => {
    const points = straightNorth(100, 10);
    points.splice(3, 0, { lat: points[2]!.lat + 1000 / M_PER_DEG_LAT, lon: 139 });
    const result = parseGpx(gpx(points));
    expect(result.error).toBeNull();
    expect(result.warnings.some((w) => w.includes('GPS'))).toBe(true);
    expect(result.course!.totalDistanceM).toBeCloseTo(100, 0);
  });

  it('trkseg の区間を接続せず、合計距離は各runの和になる', () => {
    const first = straightNorth(100);
    const second = straightNorth(100).map((p) => ({ ...p, lat: p.lat + 0.05 }));
    const result = parseGpx(gpx([...first, ...second], { segments: 2 }));
    expect(result.error).toBeNull();
    expect(result.course!.runs).toHaveLength(2);
    expect(result.course!.totalDistanceM).toBeCloseTo(200, 0);
    // 区間をまたぐ直線（約 5.5km）は距離に含めない
    expect(result.course!.totalDistanceM).toBeLessThan(300);
  });

  it('上限を超えるサイズはエラー', () => {
    const result = parseGpx(gpx(straightNorth(100)), { byteLength: 20 * 1024 * 1024 });
    expect(result.course).toBeNull();
    expect(result.error).toContain('大きすぎます');
  });

  it('点数上限を超えるとエラー', () => {
    const result = parseGpx(gpx(straightNorth(1000)), { maxPoints: 10 });
    expect(result.course).toBeNull();
    expect(result.error).toContain('上限');
  });

  it('GPX でないファイルはエラー', () => {
    expect(parseGpx('hello world').error).toContain('GPX');
    expect(parseGpx('').error).toContain('空');
    expect(parseGpx('<gpx></gpx>').error).toContain('トラックポイント');
  });

  it('短すぎるコースはエラー', () => {
    const result = parseGpx(gpx(straightNorth(10, 5)));
    expect(result.course).toBeNull();
    expect(result.error).toContain('短すぎます');
  });

  it('名前空間付きの要素も読める', () => {
    const xml = `<?xml version="1.0"?>
<gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1">
  <gpx:trk><gpx:trkseg>
    <gpx:trkpt lat="35.0" lon="139.0"><gpx:ele>1.5</gpx:ele></gpx:trkpt>
    <gpx:trkpt lat="35.001" lon="139.0"><gpx:ele>2.5</gpx:ele></gpx:trkpt>
  </gpx:trkseg></gpx:trk>
</gpx:gpx>`;
    const result = parseGpx(xml);
    expect(result.error).toBeNull();
    expect(result.course!.totalDistanceM).toBeGreaterThan(100);
  });
});
