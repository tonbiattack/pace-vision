/**
 * 地理座標ユーティリティ。
 * 局所平面（正距円筒近似）へ投影し、1単位 = 1m の描画座標に変換する。
 * 数十km程度のコースでは誤差は 0.1% 未満で、仕様の距離精度を満たす。
 */

/** 測地系の平均半径 (m)。 */
export const EARTH_RADIUS_M = 6_371_008.8;
const DEG_TO_RAD = Math.PI / 180;

export interface GeoPoint {
  lat: number;
  lon: number;
  ele?: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export function isValidLat(value: number): boolean {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLon(value: number): boolean {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

/** 2点間の大円距離 (m)。 */
export function haversine(a: GeoPoint, b: GeoPoint): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLat = lat2 - lat1;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 基準点周辺の局所平面へ投影する。
 * x = 東方向 (m)、z = 南方向 (m) とし、Three.js の -Z が北になる。
 */
export class LocalProjection {
  readonly lat0: number;
  readonly lon0: number;
  private readonly mPerDegLat: number;
  private readonly mPerDegLon: number;

  constructor(lat0: number, lon0: number) {
    this.lat0 = lat0;
    this.lon0 = lon0;
    this.mPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
    this.mPerDegLon = this.mPerDegLat * Math.cos(lat0 * DEG_TO_RAD);
  }

  project(lat: number, lon: number): Vec2 {
    return {
      x: (lon - this.lon0) * this.mPerDegLon,
      z: -(lat - this.lat0) * this.mPerDegLat,
    };
  }

  unproject(x: number, z: number): GeoPoint {
    return {
      lat: this.lat0 - z / this.mPerDegLat,
      lon: this.lon0 + x / this.mPerDegLon,
    };
  }
}

export function distance2D(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** 0..1 に丸める。 */
export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
