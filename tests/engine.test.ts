import { describe, expect, it } from 'vitest';
import { PaceEngine } from '../src/core/engine';

describe('PaceEngine: 距離と時間の積分', () => {
  it('6:00/km で 60 秒走ると約 166.67m', () => {
    const engine = new PaceEngine({ totalDistanceM: 10_000, paceSecPerKm: 360 });
    engine.start();
    engine.tick(60);
    expect(engine.distanceM).toBeCloseTo(166.6667, 3);
    expect(engine.elapsedSec).toBeCloseTo(60, 9);
    expect(engine.snapshot().speedMps).toBeCloseTo(2.7778, 3);
  });

  it('5:00/km で 60 秒走ると 200m', () => {
    const engine = new PaceEngine({ totalDistanceM: 10_000, paceSecPerKm: 300 });
    engine.start();
    engine.tick(60);
    expect(engine.distanceM).toBeCloseTo(200, 9);
  });

  it('1km を 5:00/km で 300 秒ちょうどで完走する', () => {
    const engine = new PaceEngine({ totalDistanceM: 1000, paceSecPerKm: 300 });
    engine.start();
    for (let i = 0; i < 300 * 60; i++) engine.tick(1 / 60);
    expect(engine.status).toBe('finished');
    expect(engine.distanceM).toBe(1000);
    expect(engine.elapsedSec).toBeCloseTo(300, 6);
  });

  it('フレーム数に依存しない（1回の tick と分割 tick が一致）', () => {
    const single = new PaceEngine({ totalDistanceM: 10_000, paceSecPerKm: 300 });
    const many = new PaceEngine({ totalDistanceM: 10_000, paceSecPerKm: 300 });
    single.start();
    many.start();
    single.tick(10);
    for (let i = 0; i < 600; i++) many.tick(10 / 600);
    expect(many.distanceM).toBeCloseTo(single.distanceM, 6);
    expect(many.elapsedSec).toBeCloseTo(single.elapsedSec, 9);
  });

  it('終端を超える tick でも経過時間は完走時間で止まる', () => {
    const engine = new PaceEngine({ totalDistanceM: 100, paceSecPerKm: 360 });
    engine.start();
    engine.tick(1000);
    expect(engine.status).toBe('finished');
    expect(engine.distanceM).toBe(100);
    expect(engine.elapsedSec).toBeCloseTo(36, 9);
  });
});

describe('PaceEngine: 操作', () => {
  it('一時停止中は距離も時間も増えない', () => {
    const engine = new PaceEngine({ totalDistanceM: 1000, paceSecPerKm: 300 });
    engine.start();
    engine.tick(10);
    engine.pause();
    const distance = engine.distanceM;
    const elapsed = engine.elapsedSec;
    engine.tick(10);
    expect(engine.distanceM).toBe(distance);
    expect(engine.elapsedSec).toBe(elapsed);
    engine.resume();
    engine.tick(10);
    expect(engine.distanceM).toBeCloseTo(distance + 33.333, 3);
  });

  it('走行中のペース変更で位置が飛ばない', () => {
    const engine = new PaceEngine({ totalDistanceM: 10_000, paceSecPerKm: 360 });
    engine.start();
    engine.tick(30);
    const before = engine.distanceM;
    const elapsedBefore = engine.elapsedSec;
    engine.setPace(300);
    expect(engine.distanceM).toBe(before);
    expect(engine.elapsedSec).toBe(elapsedBefore);
    engine.tick(10);
    expect(engine.distanceM).toBeCloseTo(before + 33.3333, 3);
    expect(engine.elapsedSec).toBeCloseTo(elapsedBefore + 10, 9);
  });

  it('ペースは 3:00〜10:00 に制限される', () => {
    const engine = new PaceEngine({ totalDistanceM: 1000, paceSecPerKm: 360 });
    expect(engine.setPace(60)).toBe(180);
    expect(engine.setPace(1200)).toBe(600);
  });

  it('シークで位置と経過時間が一致し、走行状態を保つ', () => {
    const engine = new PaceEngine({ totalDistanceM: 2000, paceSecPerKm: 300 });
    engine.start();
    engine.tick(10);
    engine.seek(500);
    expect(engine.distanceM).toBe(500);
    expect(engine.elapsedSec).toBeCloseTo(150, 9);
    expect(engine.status).toBe('running');
    engine.seek(2000);
    expect(engine.status).toBe('finished');
    engine.seek(100);
    expect(engine.status).toBe('paused');
  });

  it('ready 状態でのシークは途中なら一時停止、完走位置なら finished', () => {
    const engine = new PaceEngine({ totalDistanceM: 1000, paceSecPerKm: 360 });
    engine.seek(0);
    expect(engine.status).toBe('ready');
    engine.seek(100);
    expect(engine.status).toBe('paused');
    engine.seek(1000);
    expect(engine.status).toBe('finished');
  });

  it('完走後の start はリセットして再スタートする', () => {
    const engine = new PaceEngine({ totalDistanceM: 100, paceSecPerKm: 360 });
    engine.start();
    engine.tick(100);
    expect(engine.status).toBe('finished');
    engine.start();
    expect(engine.status).toBe('running');
    expect(engine.distanceM).toBe(0);
    expect(engine.elapsedSec).toBe(0);
  });

  it('リセットで初期状態へ戻る（ペースは維持）', () => {
    const engine = new PaceEngine({ totalDistanceM: 1000, paceSecPerKm: 300 });
    engine.start();
    engine.tick(50);
    engine.reset();
    expect(engine.status).toBe('ready');
    expect(engine.distanceM).toBe(0);
    expect(engine.elapsedSec).toBe(0);
    expect(engine.paceSecPerKm).toBe(300);
  });

  it('不正な dt は無視する', () => {
    const engine = new PaceEngine({ totalDistanceM: 1000, paceSecPerKm: 360 });
    engine.start();
    engine.tick(Number.NaN);
    engine.tick(-1);
    engine.tick(0);
    expect(engine.distanceM).toBe(0);
    expect(engine.elapsedSec).toBe(0);
  });

  it('全長が不正なら例外', () => {
    expect(() => new PaceEngine({ totalDistanceM: 0 })).toThrow(RangeError);
    expect(() => new PaceEngine({ totalDistanceM: Number.NaN })).toThrow(RangeError);
  });
});
