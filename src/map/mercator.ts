/**
 * 地図タイル（Web メルカトル）の座標変換。
 *
 * 地図ピッカーは OSM のラスタータイルを並べて表示するだけなので、
 * タイル番号と緯度経度の相互変換だけをここに閉じ込める。
 * 純粋関数のみ（DOM / ネットワーク非依存）なのでテストしやすい。
 */

/** 1 タイルの一辺（px）。 */
export const TILE_SIZE = 256;

export const MIN_ZOOM = 12;
export const MAX_ZOOM = 17;
export const DEFAULT_ZOOM = 14;

/** Web メルカトルが表現できる緯度の限界。 */
const MAX_LATITUDE = 85.05112878;

export interface LatLon {
  lat: number;
  lon: number;
}

export function clampLat(lat: number): number {
  return Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
}

export function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
}

/** 経度 → タイル座標（小数を含む）。 */
export function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * 2 ** zoom;
}

/** 緯度 → タイル座標（小数を含む）。 */
export function latToTileY(lat: number, zoom: number): number {
  const rad = (clampLat(lat) * Math.PI) / 180;
  const mercator = Math.log(Math.tan(rad) + 1 / Math.cos(rad));
  return ((1 - mercator / Math.PI) / 2) * 2 ** zoom;
}

export function tileXToLon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}

export function tileYToLat(y: number, zoom: number): number {
  const n = Math.PI * (1 - (2 * y) / 2 ** zoom);
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

export function latLonToWorldPx(point: LatLon, zoom: number): { x: number; y: number } {
  return {
    x: lonToTileX(point.lon, zoom) * TILE_SIZE,
    y: latToTileY(point.lat, zoom) * TILE_SIZE,
  };
}

export function worldPxToLatLon(x: number, y: number, zoom: number): LatLon {
  return {
    lat: tileYToLat(y / TILE_SIZE, zoom),
    lon: tileXToLon(x / TILE_SIZE, zoom),
  };
}

/** 2 点間の概算距離（m）。地図上の経路長表示に使う。 */
export function approxDistanceM(a: LatLon, b: LatLon): number {
  const latScale = 111_320;
  const lonScale = 111_320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lon - a.lon) * lonScale, (b.lat - a.lat) * latScale);
}

export function pathDistanceM(points: readonly LatLon[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += approxDistanceM(points[i - 1]!, points[i]!);
  }
  return total;
}
