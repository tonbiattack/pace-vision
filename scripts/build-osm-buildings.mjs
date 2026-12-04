/**
 * Overpass から取得した建物フットプリントを、サンプルコース周辺の
 * 軽量な JSON に変換する（ビルド時に一度だけ実行する想定）。
 *
 * 入力: .data/osm-buildings-raw.json （Overpass の out geom 形式）
 * 出力: src/data/osm-buildings.json
 *
 * 座標はコース起点のローカル m（x=東, z=南）に変換し、0.1m に丸める。
 * 高さは height / building:levels から推定する。データは ODbL。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const RAW = new URL('../.data/osm-buildings-raw.json', import.meta.url);
const GPX = new URL('../public/sample-course.gpx', import.meta.url);
const OUT = new URL('../src/data/osm-buildings.json', import.meta.url);

const ROUTE_RADIUS_M = 520;
const EARTH_RADIUS = 6371008.8;

function project(lat, lon, lat0, lon0) {
  const rad = Math.PI / 180;
  const x = (lon - lon0) * rad * EARTH_RADIUS * Math.cos(((lat + lat0) / 2) * rad);
  const z = -(lat - lat0) * rad * EARTH_RADIUS;
  return { x, z };
}

function parseRoute(text) {
  const points = [];
  const re = /<trkpt[^>]*lat="([-\d.]+)"[^>]*lon="([-\d.]+)"/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    points.push({ lat: Number(match[1]), lon: Number(match[2]) });
  }
  return points;
}

function distanceToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq === 0) return Math.hypot(px - ax, pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function simplify(points, tolerance) {
  if (points.length <= 3) return points;
  const sq = tolerance * tolerance;
  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;

  const visit = (first, last) => {
    let maxDist = -1;
    let index = -1;
    const [ax, az] = points[first];
    const [bx, bz] = points[last];
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegment(points[i][0], points[i][1], ax, az, bx, bz);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist * maxDist > sq) {
      keep[index] = true;
      visit(first, index);
      visit(index, last);
    }
  };

  visit(0, points.length - 1);
  return points.filter((_, i) => keep[i]);
}

function estimateHeight(tags) {
  const height = Number.parseFloat(tags.height ?? '');
  if (Number.isFinite(height) && height > 2 && height < 300) return height;
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0 && levels < 80) return levels * 3.2;
  return 7;
}

const raw = JSON.parse(readFileSync(RAW, 'utf8'));
const routeLatLon = parseRoute(readFileSync(GPX, 'utf8'));
if (routeLatLon.length < 2) throw new Error('サンプル GPX の経路が読めません');

const origin = routeLatLon[0];
const route = routeLatLon.map((point) => project(point.lat, point.lon, origin.lat, origin.lon));

const buildings = [];
let dropped = 0;

for (const element of raw.elements) {
  if (element.type !== 'way' || !Array.isArray(element.geometry)) continue;
  const ring = element.geometry
    .filter((node) => Number.isFinite(node.lat) && Number.isFinite(node.lon))
    .map((node) => {
      const { x, z } = project(node.lat, node.lon, origin.lat, origin.lon);
      return [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
    });
  if (ring.length < 3) {
    dropped++;
    continue;
  }

  let cx = 0;
  let cz = 0;
  for (const [x, z] of ring) {
    cx += x;
    cz += z;
  }
  cx /= ring.length;
  cz /= ring.length;

  let nearest = Infinity;
  for (let i = 1; i < route.length; i++) {
    const d = distanceToSegment(cx, cz, route[i - 1].x, route[i - 1].z, route[i].x, route[i].z);
    if (d < nearest) nearest = d;
    if (nearest < 20) break;
  }
  if (nearest > ROUTE_RADIUS_M) continue;

  // 最初と最後が同じ点なら閉じたリングとして扱う
  const first = ring[0];
  const last = ring[ring.length - 1];
  const closed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.2;
  const simplified = simplify(closed ? ring.slice(0, -1) : ring, 0.6);
  if (simplified.length < 3) {
    dropped++;
    continue;
  }

  buildings.push({
    h: Math.round(estimateHeight(element.tags ?? {}) * 10) / 10,
    r: simplified.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
  });
}

const output = {
  attribution: '© OpenStreetMap contributors (ODbL)',
  origin: { lat: origin.lat, lon: origin.lon },
  buildings,
};
writeFileSync(OUT, JSON.stringify(output));
console.log(
  `buildings=${buildings.length} dropped=${dropped} bytes=${JSON.stringify(output).length}`,
);
