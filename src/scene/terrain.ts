import * as THREE from 'three';
import { resampleCourse } from '../core/course';
import type { Course, Pose } from '../core/course';
import { extendBeyondEnd, leftOf } from './geom';

/**
 * コース周辺の地形を生成する。
 *
 * 河川敷コースでは、走路の左側に多摩川の水面、右側に堤防と草地が続く
 * 横断面を押し出してローポリの帯状メッシュを作る。GPX の任意コースでは
 * 川を出さず、両側に草地と市街地を並べる。
 */

interface Band {
  l0: number;
  l1: number;
  h0: number;
  h1: number;
  color: number;
  /** 0 なら平坦（道路・水面下） */
  wave: number;
  jitter: number;
}

const RIVERSIDE_BANDS: Band[] = [
  { l0: -260, l1: -80, h0: -0.5, h1: -0.5, color: 0x5c6a60, wave: 0, jitter: 0.05 },
  { l0: -80, l1: -30, h0: -0.55, h1: -0.5, color: 0x5e7a44, wave: 0.22, jitter: 0.07 },
  { l0: -30, l1: -8.5, h0: -0.5, h1: -0.08, color: 0x6f8c4f, wave: 0.18, jitter: 0.07 },
  { l0: -8.5, l1: -4, h0: -0.1, h1: -0.02, color: 0x7a9458, wave: 0.06, jitter: 0.06 },
  { l0: -4, l1: -3.1, h0: 0.02, h1: 0.12, color: 0x9a9a90, wave: 0, jitter: 0.04 },
  { l0: -3.1, l1: 3.1, h0: 0, h1: 0, color: 0x6b6f6b, wave: 0, jitter: 0.02 },
  { l0: 3.1, l1: 4, h0: 0.12, h1: 0.02, color: 0x9a9a90, wave: 0, jitter: 0.04 },
  { l0: 4, l1: 8.5, h0: -0.02, h1: -0.12, color: 0x7a9458, wave: 0.05, jitter: 0.06 },
  { l0: 8.5, l1: 17, h0: -0.12, h1: -2.7, color: 0x6a874c, wave: 0.05, jitter: 0.06 },
  { l0: 17, l1: 18.5, h0: -2.7, h1: -3.0, color: 0x8a8f72, wave: 0, jitter: 0.05 },
  { l0: 18.5, l1: 71, h0: -3.1, h1: -3.1, color: 0x56645a, wave: 0, jitter: 0.03 },
  { l0: 71, l1: 74, h0: -3.05, h1: -2.7, color: 0x8a8f72, wave: 0, jitter: 0.05 },
  { l0: 74, l1: 84, h0: -2.7, h1: -0.8, color: 0x6a874c, wave: 0.05, jitter: 0.06 },
  { l0: 84, l1: 135, h0: -0.7, h1: -0.55, color: 0x60804a, wave: 0.2, jitter: 0.07 },
  { l0: 135, l1: 300, h0: -0.5, h1: -0.5, color: 0x5c6a60, wave: 0, jitter: 0.05 },
];

const GENERIC_BANDS: Band[] = [
  { l0: -220, l1: -60, h0: -0.45, h1: -0.45, color: 0x59665d, wave: 0, jitter: 0.05 },
  { l0: -60, l1: -14, h0: -0.55, h1: -0.15, color: 0x64824b, wave: 0.22, jitter: 0.07 },
  { l0: -14, l1: -4, h0: -0.12, h1: -0.02, color: 0x748f55, wave: 0.08, jitter: 0.06 },
  { l0: -4, l1: -3.1, h0: 0.02, h1: 0.12, color: 0x9a9a90, wave: 0, jitter: 0.04 },
  { l0: -3.1, l1: 3.1, h0: 0, h1: 0, color: 0x6b6f6b, wave: 0, jitter: 0.02 },
  { l0: 3.1, l1: 4, h0: 0.12, h1: 0.02, color: 0x9a9a90, wave: 0, jitter: 0.04 },
  { l0: 4, l1: 14, h0: -0.02, h1: -0.12, color: 0x748f55, wave: 0.08, jitter: 0.06 },
  { l0: 14, l1: 60, h0: -0.15, h1: -0.55, color: 0x64824b, wave: 0.22, jitter: 0.07 },
  { l0: 60, l1: 240, h0: -0.45, h1: -0.45, color: 0x59665d, wave: 0, jitter: 0.05 },
];

export interface TerrainResult {
  group: THREE.Group;
  water: THREE.Mesh | null;
  heightAt: (lateral: number) => number;
}

export function buildTerrain(course: Course, stepM = 5): TerrainResult {
  const riverside = course.environment === 'riverside';
  const bands = riverside ? RIVERSIDE_BANDS : GENERIC_BANDS;
  const samples = extendBeyondEnd(resampleCourse(course, stepM), 60, stepM);

  const group = new THREE.Group();
  group.name = 'terrain';

  const geometry = buildBandsGeometry(samples, bands);
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
  });
  const terrain = new THREE.Mesh(geometry, material);
  terrain.receiveShadow = true;
  terrain.castShadow = false;
  terrain.matrixAutoUpdate = false;
  terrain.updateMatrix();
  group.add(terrain);

  let water: THREE.Mesh | null = null;
  if (riverside) {
    const waterGeometry = buildWaterGeometry(samples, 18, 71, -2.86);
    const waterMaterial = new THREE.MeshStandardMaterial({
      color: 0x35525c,
      roughness: 0.22,
      metalness: 0.15,
      transparent: true,
      opacity: 0.94,
    });
    water = new THREE.Mesh(waterGeometry, waterMaterial);
    water.receiveShadow = false;
    water.matrixAutoUpdate = false;
    water.updateMatrix();
    water.renderOrder = 1;
    group.add(water);
  }

  const heightAt = (lateral: number): number => {
    // 帯の内側なら線形補間、外側は端の高さを返す
    if (lateral <= bands[0]!.l0) return bands[0]!.h0;
    for (const band of bands) {
      if (lateral >= band.l0 && lateral <= band.l1) {
        const t = (lateral - band.l0) / Math.max(1e-6, band.l1 - band.l0);
        return band.h0 + (band.h1 - band.h0) * t;
      }
    }
    const last = bands[bands.length - 1]!;
    return last.h1;
  };

  return { group, water, heightAt };
}

function buildBandsGeometry(samples: Pose[], bands: Band[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const random = mulberry(0x5eed);
  const color = new THREE.Color();

  let vertexBase = 0;
  let runStart = 0;

  while (runStart < samples.length) {
    let runEnd = runStart + 1;
    const runIndex = samples[runStart]!.runIndex;
    while (runEnd < samples.length && samples[runEnd]!.runIndex === runIndex) runEnd += 1;

    const count = runEnd - runStart;
    if (count >= 2) {
      for (const band of bands) {
        const bandBase = vertexBase;

        for (let i = runStart; i < runEnd; i += 1) {
          const pose = samples[i]!;
          const left = leftOf(pose.fx, pose.fz);
          for (const [lateral, height] of [
            [band.l0, band.h0],
            [band.l1, band.h1],
          ] as const) {
            const x = pose.x + left.x * lateral;
            const z = pose.z + left.z * lateral;
            const y =
              pose.y +
              height +
              band.wave * Math.sin(x * 0.013 + band.l1) * Math.cos(z * 0.017 - band.l0) +
              (random() - 0.5) * band.jitter * 0.6;

            positions.push(x, y, z);

            const shade = 0.9 + random() * 0.18;
            color.setHex(band.color).multiplyScalar(shade);
            colors.push(color.r, color.g, color.b);
          }
        }

        for (let i = 0; i < count - 1; i += 1) {
          const a = bandBase + i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          // 上向き（a→左端, b→右端, c→次の左端）
          indices.push(a, c, b, b, c, d);
        }

        vertexBase += count * 2;
      }
    }

    runStart = runEnd;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildWaterGeometry(samples: Pose[], l0: number, l1: number, y: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  let vertexBase = 0;
  let runStart = 0;

  while (runStart < samples.length) {
    let runEnd = runStart + 1;
    const runIndex = samples[runStart]!.runIndex;
    while (runEnd < samples.length && samples[runEnd]!.runIndex === runIndex) runEnd += 1;

    const count = runEnd - runStart;
    if (count >= 2) {
      for (let i = runStart; i < runEnd; i += 1) {
        const pose = samples[i]!;
        const left = leftOf(pose.fx, pose.fz);
        positions.push(pose.x + left.x * l0, y, pose.z + left.z * l0);
        positions.push(pose.x + left.x * l1, y, pose.z + left.z * l1);
      }

      for (let i = 0; i < count - 1; i += 1) {
        const a = vertexBase + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }

      vertexBase += count * 2;
    }

    runStart = runEnd;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** 小さな決定的 PRNG（mulberry32） */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
