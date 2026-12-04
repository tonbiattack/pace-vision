import { describe, expect, it } from 'vitest';
import {
  clampLat,
  clampZoom,
  latLonToWorldPx,
  latToTileY,
  lonToTileX,
  pathDistanceM,
  tileXToLon,
  tileYToLat,
  worldPxToLatLon,
} from '../src/map/mercator';

describe('mercator', () => {
  it('経度 0 はタイル座標の中央になる', () => {
    expect(lonToTileX(0, 0)).toBe(0.5);
    expect(lonToTileX(0, 1)).toBe(1);
    expect(lonToTileX(-180, 0)).toBe(0);
    expect(lonToTileX(180, 0)).toBe(1);
  });

  it('緯度 0 はタイル座標の中央になる', () => {
    expect(latToTileY(0, 0)).toBeCloseTo(0.5, 12);
    expect(latToTileY(0, 1)).toBeCloseTo(1, 12);
  });

  it('緯度経度とタイル座標は往復できる', () => {
    for (const zoom of [12, 14, 17]) {
      for (const point of [
        { lat: 35.5705, lon: 139.6748 },
        { lat: 35.6812, lon: 139.7671 },
        { lat: 0, lon: 0 },
        { lat: -33.8688, lon: 151.2093 },
      ]) {
        const x = lonToTileX(point.lon, zoom);
        const y = latToTileY(point.lat, zoom);
        expect(tileXToLon(x, zoom)).toBeCloseTo(point.lon, 9);
        expect(tileYToLat(y, zoom)).toBeCloseTo(point.lat, 9);
      }
    }
  });

  it('ワールドピクセル座標と緯度経度は往復できる', () => {
    const zoom = 15;
    const point = { lat: 35.5705, lon: 139.6748 };
    const world = latLonToWorldPx(point, zoom);
    const back = worldPxToLatLon(world.x, world.y, zoom);
    expect(back.lat).toBeCloseTo(point.lat, 9);
    expect(back.lon).toBeCloseTo(point.lon, 9);
  });

  it('緯度とズームを範囲内に丸める', () => {
    expect(clampLat(90)).toBeLessThan(86);
    expect(clampLat(-90)).toBeGreaterThan(-86);
    expect(clampZoom(3)).toBe(12);
    expect(clampZoom(30)).toBe(17);
    expect(clampZoom(14.4)).toBe(14);
  });

  it('経路長を概算できる', () => {
    const a = { lat: 35.57, lon: 139.67 };
    const b = { lat: 35.57, lon: 139.671 };
    const distance = pathDistanceM([a, b]);
    // 緯度 35.57 の 0.001 度はおよそ 90.5m
    expect(distance).toBeGreaterThan(85);
    expect(distance).toBeLessThan(95);
    expect(pathDistanceM([a])).toBe(0);
  });
});
