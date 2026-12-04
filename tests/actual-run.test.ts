import { describe, expect, it } from 'vitest';
import { compareRun, parseActualRun, timeAtDistance } from '../src/core/actual-run';

/** 指定ペースで直線を走る GPX を作る（1 点 ≒ 11.1m 間隔）。 */
function buildGpx(options: {
  points?: number;
  paceSecPerKm?: number;
  startTime?: number;
  omitTimes?: number[];
  backStepAt?: number;
}): string {
  const count = options.points ?? 91;
  const pace = options.paceSecPerKm ?? 360;
  const start = options.startTime ?? Date.UTC(2026, 0, 1, 0, 0, 0);
  const omit = new Set(options.omitTimes ?? []);
  const rows: string[] = [];
  let distanceM = 0;
  for (let i = 0; i < count; i++) {
    const lat = 35.5 + i * 0.0001;
    const lon = 139.6;
    let timeSec = (distanceM / 1000) * pace;
    if (options.backStepAt !== undefined && i === options.backStepAt) {
      timeSec -= pace * 0.2;
    }
    distanceM += 11.1;
    const iso = new Date(start + timeSec * 1000).toISOString();
    if (omit.has(i)) {
      rows.push(`<trkpt lat="${lat.toFixed(6)}" lon="${lon}"><ele>10</ele></trkpt>`);
    } else {
      rows.push(`<trkpt lat="${lat.toFixed(6)}" lon="${lon}"><ele>10</ele><time>${iso}</time></trkpt>`);
    }
  }
  return `<?xml version="1.0"?><gpx version="1.1"><trk><name>テスト走行</name><trkseg>${rows.join(
    '',
  )}</trkseg></trk></gpx>`;
}

describe('parseActualRun', () => {
  it('タイムスタンプ付き GPX から距離と時刻を読む', () => {
    const result = parseActualRun(buildGpx({ paceSecPerKm: 360 }));
    expect(result.error).toBeNull();
    const run = result.run!;
    expect(run.totalDistanceM).toBeGreaterThan(900);
    expect(run.durationSec).toBeGreaterThan(300);
    expect(run.averagePaceSecPerKm).toBeGreaterThan(330);
    expect(run.averagePaceSecPerKm).toBeLessThan(390);
  });

  it('時刻の無い点は前後から補間し、警告を返す', () => {
    const result = parseActualRun(buildGpx({ omitTimes: [20, 21, 22] }));
    expect(result.error).toBeNull();
    expect(result.run!.warnings.some((w) => w.includes('補間'))).toBe(true);
    expect(result.run!.missingTimePoints).toBe(3);
  });

  it('時刻が逆行する点を除外する', () => {
    const result = parseActualRun(buildGpx({ backStepAt: 10 }));
    expect(result.error).toBeNull();
    expect(result.run!.warnings.some((w) => w.includes('逆行'))).toBe(true);
    for (let i = 1; i < result.run!.points.length; i++) {
      expect(result.run!.points[i]!.timeSec).toBeGreaterThan(result.run!.points[i - 1]!.timeSec);
    }
  });

  it('時刻が無い GPX はエラーにする', () => {
    const gpx = buildGpx({ omitTimes: Array.from({ length: 91 }, (_, i) => i) });
    const result = parseActualRun(gpx);
    expect(result.run).toBeNull();
    expect(result.error).toContain('<time>');
  });

  it('GPX でないテキストはエラーにする', () => {
    const result = parseActualRun('hello');
    expect(result.run).toBeNull();
    expect(result.error).toContain('GPX');
  });

  it('name を読む', () => {
    const result = parseActualRun(buildGpx({}));
    expect(result.run!.name).toBe('テスト走行');
  });
});

describe('timeAtDistance', () => {
  it('区間内を線形補間する', () => {
    const run = parseActualRun(buildGpx({ paceSecPerKm: 360 })).run!;
    const t = timeAtDistance(run, 500)!;
    expect(t).toBeGreaterThan(160);
    expect(t).toBeLessThan(200);
  });

  it('範囲外は null', () => {
    const run = parseActualRun(buildGpx({ paceSecPerKm: 360 })).run!;
    expect(timeAtDistance(run, run.totalDistanceM + 100)).toBeNull();
  });
});

describe('compareRun', () => {
  it('目標ペースどおりならゴール差が小さい', () => {
    const run = parseActualRun(buildGpx({ paceSecPerKm: 360 })).run!;
    const comparison = compareRun(run, 360, run.totalDistanceM);
    expect(Math.abs(comparison.goalDeltaSec)).toBeLessThan(5);
    expect(comparison.splits.length).toBeGreaterThan(0);
    const last = comparison.splits[comparison.splits.length - 1]!;
    expect(Math.abs(last.deltaSec ?? 999)).toBeLessThan(5);
  });

  it('遅い走行は正の差になる', () => {
    const run = parseActualRun(buildGpx({ paceSecPerKm: 390 })).run!;
    const comparison = compareRun(run, 360, run.totalDistanceM);
    expect(comparison.goalDeltaSec).toBeGreaterThan(20);
    expect(comparison.averageDeltaSecPerKm).toBeGreaterThan(20);
  });

  it('コース距離と大きく違う場合は警告する', () => {
    const run = parseActualRun(buildGpx({ paceSecPerKm: 360 })).run!;
    const comparison = compareRun(run, 360, run.totalDistanceM * 2);
    expect(comparison.warnings.some((w) => w.includes('異なります'))).toBe(true);
  });

  it('500m ごとの区間を作る', () => {
    const run = parseActualRun(buildGpx({ paceSecPerKm: 360 })).run!;
    const comparison = compareRun(run, 360, run.totalDistanceM);
    expect(comparison.splits[0]!.distanceM).toBe(500);
    expect(comparison.splits[comparison.splits.length - 1]!.distanceM).toBeCloseTo(
      comparison.totalDistanceM,
      5,
    );
  });
});
