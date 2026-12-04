import { describe, expect, it } from 'vitest';
import {
  clampPace,
  DEFAULT_PACE_SEC,
  estimateRemainingSeconds,
  formatDistance,
  formatDuration,
  formatPace,
  formatPaceLong,
  formatSpeed,
  MAX_PACE_SEC,
  MIN_PACE_SEC,
  PACE_PRESETS,
  paceToSpeedMps,
  parsePaceInput,
} from '../src/core/pace';

describe('ペース計算', () => {
  it('速度は 1000 / 秒/km になる', () => {
    expect(paceToSpeedMps(300)).toBeCloseTo(3.333333, 5);
    expect(paceToSpeedMps(360)).toBeCloseTo(2.777777, 5);
    expect(paceToSpeedMps(240)).toBeCloseTo(4.166666, 5);
  });

  it('プリセットは仕様どおり', () => {
    expect([...PACE_PRESETS]).toEqual([180, 240, 300, 340, 360, 390, 420]);
  });

  it('範囲外は 3:00〜10:00 に丸める', () => {
    expect(clampPace(100)).toBe(MIN_PACE_SEC);
    expect(clampPace(900)).toBe(MAX_PACE_SEC);
    expect(clampPace(Number.NaN)).toBe(DEFAULT_PACE_SEC);
  });
});

describe('ペース表示', () => {
  it('秒を m:ss 形式にする', () => {
    expect(formatPace(360)).toBe('6:00');
    expect(formatPace(340)).toBe('5:40');
    expect(formatPace(299.4)).toBe('4:59');
    expect(formatPace(299.6)).toBe('5:00');
    expect(formatPaceLong(360)).toBe('6分00秒');
  });

  it('経過時間を h:mm:ss / m:ss で表示する', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(59.9)).toBe('0:59');
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3723.4)).toBe('1:02:03');
  });

  it('距離と速度の表示', () => {
    expect(formatDistance(999.6)).toBe('1.00 km');
    expect(formatDistance(166.67)).toBe('167 m');
    expect(formatSpeed(paceToSpeedMps(360))).toBe('10.0');
  });

  it('残り時間の目安', () => {
    expect(estimateRemainingSeconds(500, 300)).toBe(150);
  });
});

describe('ペース入力のパース', () => {
  it('m:ss と秒数を受け付ける', () => {
    expect(parsePaceInput('6:00')).toBe(360);
    expect(parsePaceInput(' 5:40 ')).toBe(340);
    expect(parsePaceInput('5：40')).toBe(340);
    expect(parsePaceInput('360')).toBe(360);
    expect(parsePaceInput('3:00')).toBe(180);
    expect(parsePaceInput('10:00')).toBe(600);
  });

  it('不正・範囲外は null', () => {
    expect(parsePaceInput('')).toBeNull();
    expect(parsePaceInput('abc')).toBeNull();
    expect(parsePaceInput('6:60')).toBeNull();
    expect(parsePaceInput('2:59')).toBeNull();
    expect(parsePaceInput('10:01')).toBeNull();
    expect(parsePaceInput('6:0:0')).toBeNull();
  });
});
