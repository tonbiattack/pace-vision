import * as THREE from 'three';
import { resampleCourse } from '../core/course';
import type { Course, Pose } from '../core/course';
import { extendBeyondEnd, leftOf } from './geom';
import {
  makeAsphaltTexture,
  makeDirtTexture,
  makeGrassTexture,
  makeGravelTexture,
  makeUrbanTexture,
  makeWaterNormalTexture,
} from './textures';

/**
 * コース周辺の地形。
 *
 * 河川敷コースは、走路（堤防の天端）から川側へ堤防の法面・河川敷・砂利・水面と
 * 下り、陸側は一段低い市街地へ下がる横断面を押し出す。GPX の任意コースは
 * 川を出さず、両側に草地と市街地を並べる。
 *
 * 面ごとにマテリアルを分け、UV を世界スケールで貼ることで、
 * 草地・土・砂利・舗装の見た目を近づけている。
 */

type SurfaceKind = 'grass' | 'dirt' | 'gravel' | 'urban' | 'asphalt' | 'waterbed';

interface SurfaceBand {
  l0: number;
  l1: number;
  kind: SurfaceKind;
}

interface ProfilePoint {
  lateral: number;
  height: number;
}

/** 多摩川河川敷の横断面（lateral は進行方向の左が +）。 */
const RIVERSIDE_PROFILE: ProfilePoint[] = [
  { lateral: -700, height: -1.2 },
  { lateral: -60, height: -1.2 },
  { lateral: -9, height: -0.05 },
  { lateral: -4.2, height: -0.02 },
  { lateral: -3.15, height: 0 },
  { lateral: 3.15, height: 0 },
  { lateral: 4.2, height: -0.02 },
  { lateral: 8, height: -0.05 },
  { lateral: 26, height: -5.5 },
  { lateral: 60, height: -5.8 },
  { lateral: 90, height: -6.4 },
  { lateral: 330, height: -6.8 },
  { lateral: 350, height: -6.4 },
  { lateral: 370, height: -2.0 },
  { lateral: 390, height: 0.5 },
  { lateral: 700, height: 0.5 },
];

const RIVERSIDE_SURFACES: SurfaceBand[] = [
  { l0: -700, l1: -60, kind: 'urban' },
  { l0: -60, l1: -9, kind: 'grass' },
  { l0: -9, l1: -4.2, kind: 'grass' },
  { l0: -4.2, l1: -3.15, kind: 'dirt' },
  { l0: -3.15, l1: 3.15, kind: 'asphalt' },
  { l0: 3.15, l1: 4.2, kind: 'dirt' },
  { l0: 4.2, l1: 8, kind: 'grass' },
  { l0: 8, l1: 26, kind: 'grass' },
  { l0: 26, l1: 60, kind: 'grass' },
  { l0: 60, l1: 90, kind: 'gravel' },
  { l0: 90, l1: 330, kind: 'waterbed' },
  { l0: 330, l1: 350, kind: 'gravel' },
  { l0: 350, l1: 370, kind: 'grass' },
  { l0: 370, l1: 390, kind: 'grass' },
  { l0: 390, l1: 700, kind: 'urban' },
];

/** 川のないコース用の横断面。 */
const GENERIC_PROFILE: ProfilePoint[] = [
  { lateral: -300, height: -0.8 },
  { lateral: -60, height: -0.8 },
  { lateral: -12, height: -0.05 },
  { lateral: -4.2, height: -0.02 },
  { lateral: -3.15, height: 0 },
  { lateral: 3.15, height: 0 },
  { lateral: 4.2, height: -0.02 },
  { lateral: 12, height: -0.05 },
  { lateral: 60, height: -0.8 },
  { lateral: 300, height: -0.8 },
];

const GENERIC_SURFACES: SurfaceBand[] = [
  { l0: -300, l1: -60, kind: 'urban' },
  { l0: -60, l1: -12, kind: 'grass' },
  { l0: -12, l1: -4.2, kind: 'grass' },
  { l0: -4.2, l1: -3.15, kind: 'dirt' },
  { l0: -3.15, l1: 3.15, kind: 'asphalt' },
  { l0: 3.15, l1: 4.2, kind: 'dirt' },
  { l0: 4.2, l1: 12, kind: 'grass' },
  { l0: 12, l1: 60, kind: 'grass' },
  { l0: 60, l1: 300, kind: 'urban' },
];

const UV_SCALE: Record<SurfaceKind, number> = {
  grass: 7,
  dirt: 3.4,
  gravel: 4.2,
  urban: 9,
  asphalt: 6,
  waterbed: 7,
};

export interface TerrainResult {
  group: THREE.Group;
  water: THREE.Mesh | null;
  heightAt: (lateral: number) => number;
}

export function buildTerrain(course: Course, stepM = 5): TerrainResult {
  const riverside = course.environment === 'riverside';
  const profile = riverside ? RIVERSIDE_PROFILE : GENERIC_PROFILE;
  const surfaces = riverside ? RIVERSIDE_SURFACES : GENERIC_SURFACES;
  const samples = extendBeyondEnd(resampleCourse(course, stepM), 60, stepM);

  const group = new THREE.Group();
  group.name = 'terrain';

  const heightAt = (lateral: number): number => profileHeight(profile, lateral);

  const materials = createMaterials();
  for (const kind of Object.keys(materials) as SurfaceKind[]) {
    const geometry = buildSurfaceGeometry(samples, surfaces, profile, kind);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, materials[kind]);
    mesh.name = `terrain:${kind}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }

  let water: THREE.Mesh | null = null;
  if (riverside) {
    const waterGeometry = buildWaterGeometry(samples, 90, 330, -6.35);
    const waterMaterial = new THREE.MeshStandardMaterial({
      color: 0x416a76,
      roughness: 0.14,
      metalness: 0.08,
      normalMap: makeWaterNormalTexture(),
      normalScale: new THREE.Vector2(0.42, 0.42),
    });
    waterMaterial.normalMap!.repeat.set(46, 26);
    water = new THREE.Mesh(waterGeometry, waterMaterial);
    water.name = 'water';
    water.receiveShadow = false;
    water.matrixAutoUpdate = false;
    water.updateMatrix();
    water.renderOrder = 1;
    group.add(water);
  }

  return { group, water, heightAt };
}

function createMaterials(): Record<SurfaceKind, THREE.MeshStandardMaterial> {
  return {
    grass: new THREE.MeshStandardMaterial({ map: makeGrassTexture(), roughness: 1, metalness: 0 }),
    dirt: new THREE.MeshStandardMaterial({ map: makeDirtTexture(), roughness: 1, metalness: 0 }),
    gravel: new THREE.MeshStandardMaterial({ map: makeGravelTexture(), roughness: 1, metalness: 0 }),
    urban: new THREE.MeshStandardMaterial({ map: makeUrbanTexture(), roughness: 0.98, metalness: 0 }),
    asphalt: new THREE.MeshStandardMaterial({ map: makeAsphaltTexture(), roughness: 0.94, metalness: 0 }),
    waterbed: new THREE.MeshStandardMaterial({ color: 0x37443f, roughness: 1, metalness: 0 }),
  };
}

function profileHeight(profile: ProfilePoint[], lateral: number): number {
  const first = profile[0]!;
  if (lateral <= first.lateral) return first.height;
  for (let i = 1; i < profile.length; i += 1) {
    const previous = profile[i - 1]!;
    const current = profile[i]!;
    if (lateral <= current.lateral) {
      const span = Math.max(1e-6, current.lateral - previous.lateral);
      const t = (lateral - previous.lateral) / span;
      return previous.height + (current.height - previous.height) * t;
    }
  }
  return profile[profile.length - 1]!.height;
}

function buildSurfaceGeometry(
  samples: Pose[],
  surfaces: SurfaceBand[],
  profile: ProfilePoint[],
  kind: SurfaceKind,
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const scale = UV_SCALE[kind];
  const grass = kind === 'grass';

  let vertexBase = 0;
  let runStart = 0;

  while (runStart < samples.length) {
    let runEnd = runStart + 1;
    const runIndex = samples[runStart]!.runIndex;
    while (runEnd < samples.length && samples[runEnd]!.runIndex === runIndex) runEnd += 1;

    const count = runEnd - runStart;
    if (count >= 2) {
      for (const surface of surfaces) {
        if (surface.kind !== kind) continue;
        const base = vertexBase;

        for (let i = runStart; i < runEnd; i += 1) {
          const pose = samples[i]!;
          const left = leftOf(pose.fx, pose.fz);
          for (const lateral of [surface.l0, surface.l1]) {
            const x = pose.x + left.x * lateral;
            const z = pose.z + left.z * lateral;
            const ground = profileHeight(profile, lateral);
            const ripple = grass ? 0.1 * Math.sin(x * 0.23 + z * 0.11) : 0;
            positions.push(x, pose.y + ground + ripple, z);
            uvs.push(pose.distanceM / scale, lateral / scale);
          }
        }

        for (let i = 0; i < count - 1; i += 1) {
          const a = base + i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          indices.push(a, c, b, b, c, d);
        }

        vertexBase += count * 2;
      }
    }

    runStart = runEnd;
  }

  if (indices.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildWaterGeometry(samples: Pose[], l0: number, l1: number, y: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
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
        uvs.push(pose.distanceM / 30, 0, pose.distanceM / 30, 1);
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
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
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
