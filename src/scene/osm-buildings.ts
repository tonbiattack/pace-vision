import * as THREE from 'three';
import { resampleCourse } from '../core/course';
import type { Course, Pose } from '../core/course';
import { leftOf } from './geom';
import { makeFacadeTexture, makeWindowMaskTexture } from './textures';
import data from '../data/osm-buildings.json';

/**
 * OpenStreetMap の建物フットプリント（ODbL）から、走路沿いの市街地を作る。
 *
 * データは scripts/build-osm-buildings.mjs がサンプルコース周辺だけを
 * 間引いて生成したもの。建物は走路からの左右（lateral）で陸側か対岸かを
 * 判定し、堤防や河川敷にかかるものは捨てる。
 */

interface RawBuilding {
  h: number;
  r: [number, number][];
}

interface OsmData {
  attribution: string;
  origin: { lat: number; lon: number };
  buildings: RawBuilding[];
}

export interface OsmBuildingsResult {
  group: THREE.Group;
  /** 夜に窓を光らせるためのマテリアル */
  material: THREE.MeshStandardMaterial;
  count: number;
}

const WALL_COLORS = [0xbcb6a8, 0xa9a79b, 0xc6c1b2, 0x9da3a3, 0xb2a99b, 0xc9c4b6];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function buildOsmBuildings(course: Course): OsmBuildingsResult {
  const samples = resampleCourse(course, 10);
  const buildings = (data as OsmData).buildings;

  const wallPositions: number[] = [];
  const wallUvs: number[] = [];
  const wallColors: number[] = [];
  const wallIndices: number[] = [];

  const roofPositions: number[] = [];
  const roofColors: number[] = [];
  const roofIndices: number[] = [];

  const color = new THREE.Color();
  let kept = 0;

  for (const building of buildings) {
    if (building.h < 3 || building.r.length < 3) continue;

    let cx = 0;
    let cz = 0;
    for (const [x, z] of building.r) {
      cx += x;
      cz += z;
    }
    cx /= building.r.length;
    cz /= building.r.length;

    // 実在の街区でも所々に空き地がある。決定的なハッシュで一部を間引く。
    if (hashString(`${cx.toFixed(1)},${cz.toFixed(1)}`) % 9 === 0) continue;

    const { lateral } = nearestLateral(samples, cx, cz);
    let baseY: number;
    if (lateral < -55) baseY = -1.25;
    else if (lateral > 385) baseY = 0.45;
    else continue;

    // 走路から遠すぎる建物は霧に隠れるので省く
    if (Math.abs(lateral) > 520) continue;

    const height = Math.min(80, building.h);
    const tint = WALL_COLORS[Math.floor((Math.abs(cx * 7 + cz * 13) % WALL_COLORS.length)) % WALL_COLORS.length]!;
    color.setHex(tint).multiplyScalar(0.92 + ((Math.abs(cx + cz) * 0.37) % 0.16));

    const ring = building.r;
    const vertexBase = wallPositions.length / 3;
    let wallCount = 0;

    for (let i = 0; i < ring.length; i += 1) {
      const [x1, z1] = ring[i]!;
      const [x2, z2] = ring[(i + 1) % ring.length]!;
      const dx = x2 - x1;
      const dz = z2 - z1;
      const length = Math.hypot(dx, dz);
      if (length < 0.5) continue;

      wallPositions.push(x1, baseY, z1, x2, baseY, z2, x2, baseY + height, z2, x1, baseY + height, z1);
      wallUvs.push(0, 0, length / 8, 0, length / 8, height / 8, 0, height / 8);
      for (let v = 0; v < 4; v += 1) wallColors.push(color.r, color.g, color.b);

      const a = vertexBase + wallCount * 4;
      wallIndices.push(a, a + 1, a + 2, a, a + 2, a + 3);
      wallCount += 1;
    }

    // 屋根（単純なファン。凹んだフットプリントでも遠目には破綻しにくい）
    const roofBase = roofPositions.length / 3;
    const top = baseY + height;
    for (const [x, z] of ring) roofPositions.push(x, top, z);
    color.multiplyScalar(0.62);
    for (let i = 0; i < ring.length; i += 1) roofColors.push(color.r, color.g, color.b);
    for (let i = 1; i < ring.length - 1; i += 1) roofIndices.push(roofBase, roofBase + i, roofBase + i + 1);

    kept += 1;
  }

  const wallsGeometry = new THREE.BufferGeometry();
  wallsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wallPositions, 3));
  wallsGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(wallUvs, 2));
  wallsGeometry.setAttribute('color', new THREE.Float32BufferAttribute(wallColors, 3));
  wallsGeometry.setIndex(wallIndices);
  wallsGeometry.computeVertexNormals();
  wallsGeometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    map: makeFacadeTexture(),
    emissiveMap: makeWindowMaskTexture(),
    emissive: 0xffd7a0,
    emissiveIntensity: 0,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const walls = new THREE.Mesh(wallsGeometry, material);
  walls.name = 'osm-buildings';
  walls.receiveShadow = true;
  walls.castShadow = false;

  const roofsGeometry = new THREE.BufferGeometry();
  roofsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(roofPositions, 3));
  roofsGeometry.setAttribute('color', new THREE.Float32BufferAttribute(roofColors, 3));
  roofsGeometry.setIndex(roofIndices);
  roofsGeometry.computeVertexNormals();
  roofsGeometry.computeBoundingSphere();

  const roofs = new THREE.Mesh(
    roofsGeometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  roofs.name = 'osm-roofs';
  roofs.receiveShadow = true;

  const group = new THREE.Group();
  group.name = 'osm-buildings';
  group.add(walls, roofs);

  return { group, material, count: kept };
}

function nearestLateral(samples: Pose[], x: number, z: number): { lateral: number } {
  let best = samples[0]!;
  let bestDistance = Infinity;
  for (const pose of samples) {
    const dx = x - pose.x;
    const dz = z - pose.z;
    const distance = dx * dx + dz * dz;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = pose;
    }
  }
  const left = leftOf(best.fx, best.fz);
  return { lateral: (x - best.x) * left.x + (z - best.z) * left.z };
}
