#!/usr/bin/env node
/**
 * サンプルコース（多摩川河川敷・ガス橋〜丸子橋）の GPX を生成する。
 *
 * - src/core/sample.ts の SAMPLE_ANCHORS / Catmull-Rom 補間と同じ考え方で、
 *   アンカー間を約 5m 間隔の点列に展開する。
 * - 出力先: public/sample-course.gpx（アプリの「サンプルGPX」として配布する）
 *
 * 使い方: npm run sample:gpx
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ANCHORS = [
  [35.5629, 139.6804],
  [35.5666, 139.6792],
  [35.5706, 139.6772],
  [35.5749, 139.6748],
  [35.5791, 139.6722],
  [35.5827, 139.6701],
  [35.5851, 139.6692],
];

const STEP_M = 5;
const EARTH_RADIUS_M = 6371008.8;

const rad = (deg) => (deg * Math.PI) / 180;

function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Catmull-Rom（centripetal ではなく一様）で区間を補間する。 */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a, b, c, d) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

/** 全アンカーを細かく補間してから、約 STEP_M 間隔に間引く。 */
function buildTrack() {
  const dense = [];
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    const p0 = ANCHORS[Math.max(0, i - 1)];
    const p1 = ANCHORS[i];
    const p2 = ANCHORS[i + 1];
    const p3 = ANCHORS[Math.min(ANCHORS.length - 1, i + 2)];
    const segLength = haversine(p1, p2);
    const steps = Math.max(8, Math.ceil(segLength / 1.5));
    for (let s = 0; s < steps; s++) {
      dense.push(catmullRom(p0, p1, p2, p3, s / steps));
    }
  }
  dense.push(ANCHORS[ANCHORS.length - 1]);

  const track = [dense[0]];
  let carry = 0;
  for (let i = 1; i < dense.length; i++) {
    const d = haversine(track[track.length - 1], dense[i]);
    carry += d;
    if (carry >= STEP_M) {
      track.push(dense[i]);
      carry = 0;
    }
  }
  if (track[track.length - 1] !== dense[dense.length - 1]) track.push(dense[dense.length - 1]);
  return track;
}

function main() {
  const track = buildTrack();
  const start = new Date('2026-11-01T06:00:00Z');

  const points = track
    .map(([lat, lon], i) => {
      // 河川敷らしい緩やかな標高変化（8〜13m）
      const ele = 10 + Math.sin(i / 24) * 1.6 + Math.sin(i / 7) * 0.35;
      const time = new Date(start.getTime() + i * 3000).toISOString();
      return `      <trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">
        <ele>${ele.toFixed(1)}</ele>
        <time>${time}</time>
      </trkpt>`;
    })
    .join('\n');

  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="pace-vision sample generator"
     xmlns="http://www.topografix.com/GPX/1/1"
     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
     xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>多摩川河川敷（ガス橋〜丸子橋）</name>
    <desc>Pace Vision のサンプルコース。OpenStreetMap を参考にした近似で、測量値ではありません。</desc>
  </metadata>
  <trk>
    <name>多摩川河川敷（ガス橋〜丸子橋）</name>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>
`;

  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(here, '..', 'public', 'sample-course.gpx');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, gpx, 'utf8');

  let total = 0;
  for (let i = 1; i < track.length; i++) total += haversine(track[i - 1], track[i]);

  // 実測走行のサンプル: 同じコースを 5:52 前後で走り、1.6km 付近で 10 秒停止する。
  const actualPoints = buildActualTrack(track);
  const actualGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="pace-vision sample generator"
     xmlns="http://www.topografix.com/GPX/1/1"
     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
     xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>サンプル実測走行（5:52 前後）</name>
    <desc>Pace Vision の比較モード用サンプル。1.6km 付近で 10 秒停止する想定の架空データです。</desc>
  </metadata>
  <trk>
    <name>サンプル実測走行（5:52 前後）</name>
    <trkseg>
${actualPoints}
    </trkseg>
  </trk>
</gpx>
`;
  const actualOut = resolve(here, '..', 'public', 'sample-actual.gpx');
  writeFileSync(actualOut, actualGpx, 'utf8');

  console.log(`wrote ${out}`);
  console.log(`points: ${track.length}, distance: ${(total / 1000).toFixed(2)} km`);
  console.log(`wrote ${actualOut}`);
}

/**
 * 実測走行サンプル: 区間ごとにペースを変え、1.6km 付近に 10 秒の停止を入れる。
 * ペースは「秒/km」。
 */
function buildActualTrack(track) {
  const start = new Date('2026-11-01T06:00:00Z');
  const paceAt = (d) => {
    if (d < 800) return 348;
    if (d < 1600) return 344;
    if (d < 2200) return 360;
    return 362;
  };
  let distance = 0;
  let elapsed = 0;
  const rows = [];
  for (let i = 0; i < track.length; i++) {
    if (i > 0) {
      const ds = haversine(track[i - 1], track[i]);
      elapsed += (ds / 1000) * paceAt(distance);
      distance += ds;
      if (distance >= 1600 && distance - ds < 1600) elapsed += 10;
    }
    const [lat, lon] = track[i];
    const ele = 10 + Math.sin(i / 24) * 1.6 + Math.sin(i / 7) * 0.35;
    const time = new Date(start.getTime() + elapsed * 1000).toISOString();
    rows.push(`      <trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">
        <ele>${ele.toFixed(1)}</ele>
        <time>${time}</time>
      </trkpt>`);
  }
  return rows.join('\n');
}

main();
