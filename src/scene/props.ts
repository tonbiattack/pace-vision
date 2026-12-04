import * as THREE from 'three';
import { resampleCourse } from '../core/course';
import type { Course, Pose } from '../core/course';
import { leftOf, offsetPoint } from './geom';
import { mulberry } from './terrain';
import { makeGlowTexture } from './textures';

export interface PropsResult {
  group: THREE.Group;
  /** 夜間に発光させる街灯のヘッド */
  lampMaterial: THREE.MeshStandardMaterial;
  /** 夜間に反射する路面ポスト */
  reflectorMaterial: THREE.MeshStandardMaterial;
  /** 夜間に街灯の周囲をぼんやり光らせるグロー */
  lampGlowMaterial: THREE.PointsMaterial;
}

interface Placement {
  pose: Pose;
  lateral: number;
  jitterX: number;
  jitterZ: number;
  random: number;
}

/**
 * 街路樹・建物・街灯・路側ポストなどの周辺物。
 * インスタンスメッシュで描画数を抑える。
 */
export function buildProps(course: Course, heightAt: (lateral: number) => number): PropsResult {
  const riverside = course.environment === 'riverside';
  const samples = resampleCourse(course, 4);
  const group = new THREE.Group();
  group.name = 'props';
  const rand = mulberry(0x9a71);

  // ---------------------------------------------------------------- 街路樹
  const treePlacements: Placement[] = [];
  const treeSides = riverside ? [-16, -24, 6.4, 92, 104] : [-18, -30, 18, 30];
  for (let d = 8; d < course.totalDistanceM - 8; d += 11) {
    const base = sampleAt(samples, d);
    if (!base) continue;
    for (const lateral of treeSides) {
      if (rand() < 0.18) continue;
      treePlacements.push({
        pose: base,
        lateral: lateral + (rand() - 0.5) * 3.2,
        jitterX: (rand() - 0.5) * 2.4,
        jitterZ: (rand() - 0.5) * 4,
        random: rand(),
      });
    }
  }

  const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.24, 2.6, 5);
  trunkGeometry.translate(0, 1.3, 0);
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, treePlacements.length);

  const crownGeometry = new THREE.ConeGeometry(1.7, 4.6, 6);
  crownGeometry.translate(0, 4.2, 0);
  const crownMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    flatShading: true,
  });
  const crowns = new THREE.InstancedMesh(crownGeometry, crownMaterial, treePlacements.length);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const crownPalette = [0x4f7a3f, 0x5c8a47, 0x446b39, 0x668f4c];

  treePlacements.forEach((p, i) => {
    const left = leftOf(p.pose.fx, p.pose.fz);
    const point = offsetPoint(p.pose, p.lateral, 0);
    const x = point.x + p.jitterX;
    const z = point.z + p.jitterZ;
    const ground = p.pose.y + heightAt(p.lateral);
    const scale = 0.75 + p.random * 0.7;

    dummy.position.set(x, ground, z);
    dummy.rotation.set(0, p.random * Math.PI * 2, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    color
      .setHex(crownPalette[Math.floor(p.random * crownPalette.length) % crownPalette.length]!)
      .multiplyScalar(0.9 + p.random * 0.2);
    crowns.setColorAt(i, color);
    // 使わない変数警告を避ける（left は将来の向き調整用）
    void left;
  });

  trunks.castShadow = true;
  crowns.castShadow = true;
  crowns.receiveShadow = true;
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  group.add(trunks, crowns);

  // ---------------------------------------------------------------- 建物
  const buildingPlacements: Placement[] = [];
  const buildingSides = riverside ? [-46, -62, -80, 168, 196] : [-72, -96, 72, 96];
  for (let d = 10; d < course.totalDistanceM - 10; d += 22) {
    const base = sampleAt(samples, d);
    if (!base) continue;
    for (const lateral of buildingSides) {
      if (rand() < 0.22) continue;
      buildingPlacements.push({
        pose: base,
        lateral: lateral + (rand() - 0.5) * 10,
        jitterX: (rand() - 0.5) * 6,
        jitterZ: (rand() - 0.5) * 10,
        random: rand(),
      });
    }
  }

  const buildingGeometry = new THREE.BoxGeometry(1, 1, 1);
  buildingGeometry.translate(0, 0.5, 0);
  const buildingMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.06,
    flatShading: true,
  });
  const buildings = new THREE.InstancedMesh(buildingGeometry, buildingMaterial, buildingPlacements.length);
  const buildingPalette = [0x9aa4a4, 0xb2b5ac, 0x8a9499, 0xa8a29a, 0xc2c4bb];

  buildingPlacements.forEach((p, i) => {
    const point = offsetPoint(p.pose, p.lateral, 0);
    const ground = p.pose.y + heightAt(p.lateral);
    const height = riverside ? 5 + p.random * 26 : 4 + p.random * 17;
    const width = 6 + p.random * 9;
    const depth = 6 + p.random * 9;

    dummy.position.set(point.x + p.jitterX, ground - 0.4, point.z + p.jitterZ);
    dummy.rotation.set(0, p.pose.headingRad + (p.random - 0.5) * 0.5, 0);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    buildings.setMatrixAt(i, dummy.matrix);
    color
      .setHex(buildingPalette[Math.floor(p.random * buildingPalette.length) % buildingPalette.length]!)
      .multiplyScalar(0.85 + p.random * 0.3);
    buildings.setColorAt(i, color);
  });

  buildings.castShadow = false;
  buildings.receiveShadow = true;
  buildings.instanceMatrix.needsUpdate = true;
  if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
  group.add(buildings);

  // ---------------------------------------------------------------- 街灯
  const lampPlacements: Placement[] = [];
  for (let d = 18; d < course.totalDistanceM - 12; d += 36) {
    const base = sampleAt(samples, d);
    if (!base) continue;
    const lateral = riverside ? -3.75 : 3.75;
    lampPlacements.push({ pose: base, lateral, jitterX: 0, jitterZ: 0, random: rand() });
  }

  const poleGeometry = new THREE.CylinderGeometry(0.07, 0.1, 4.7, 6);
  poleGeometry.translate(0, 2.35, 0);
  const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x4c5457, roughness: 0.7, metalness: 0.4 });
  const poles = new THREE.InstancedMesh(poleGeometry, poleMaterial, lampPlacements.length);

  const headGeometry = new THREE.BoxGeometry(1.15, 0.13, 0.3);
  headGeometry.translate(-0.52, 4.62, 0);
  const lampMaterial = new THREE.MeshStandardMaterial({
    color: 0x2b3033,
    emissive: 0xffe2a8,
    emissiveIntensity: 0,
    roughness: 0.5,
  });
  const heads = new THREE.InstancedMesh(headGeometry, lampMaterial, lampPlacements.length);

  lampPlacements.forEach((p, i) => {
    const point = offsetPoint(p.pose, p.lateral, 0);
    const ground = p.pose.y + heightAt(p.lateral);
    dummy.position.set(point.x, ground, point.z);
    dummy.rotation.set(0, p.pose.headingRad, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    heads.setMatrixAt(i, dummy.matrix);
  });

  poles.castShadow = true;
  poles.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  group.add(poles, heads);

  // 街灯のにじみ（夜だけ不透明度を上げる）。Points 1つで済ませる。
  const glowPositions = new Float32Array(lampPlacements.length * 3);
  lampPlacements.forEach((p, i) => {
    const point = offsetPoint(p.pose, p.lateral - 0.52, 4.6);
    glowPositions[i * 3] = point.x;
    glowPositions[i * 3 + 1] = point.y;
    glowPositions[i * 3 + 2] = point.z;
  });
  const glowGeometry = new THREE.BufferGeometry();
  glowGeometry.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
  const lampGlowMaterial = new THREE.PointsMaterial({
    map: makeGlowTexture(),
    color: 0xffdfae,
    size: 2.6,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const glow = new THREE.Points(glowGeometry, lampGlowMaterial);
  glow.name = 'lamp-glow';
  group.add(glow);

  // ---------------------------------------------------------------- 路側ポスト
  const postPlacements: Placement[] = [];
  for (let d = 6; d < course.totalDistanceM - 6; d += 14) {
    const base = sampleAt(samples, d);
    if (!base) continue;
    postPlacements.push({ pose: base, lateral: riverside ? -2.95 : 2.95, jitterX: 0, jitterZ: 0, random: rand() });
  }

  const postGeometry = new THREE.CylinderGeometry(0.05, 0.055, 0.85, 5);
  postGeometry.translate(0, 0.42, 0);
  const postMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d8cc, roughness: 0.6 });
  const posts = new THREE.InstancedMesh(postGeometry, postMaterial, postPlacements.length);

  const reflectorGeometry = new THREE.BoxGeometry(0.11, 0.11, 0.05);
  reflectorGeometry.translate(0, 0.74, 0);
  const reflectorMaterial = new THREE.MeshStandardMaterial({
    color: 0x401c10,
    emissive: 0xff8a3c,
    emissiveIntensity: 0,
    roughness: 0.4,
  });
  const reflectors = new THREE.InstancedMesh(reflectorGeometry, reflectorMaterial, postPlacements.length);

  postPlacements.forEach((p, i) => {
    const point = offsetPoint(p.pose, p.lateral, 0);
    const ground = p.pose.y + heightAt(p.lateral);
    dummy.position.set(point.x, ground, point.z);
    dummy.rotation.set(0, p.pose.headingRad, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    posts.setMatrixAt(i, dummy.matrix);
    reflectors.setMatrixAt(i, dummy.matrix);
  });

  posts.castShadow = false;
  posts.instanceMatrix.needsUpdate = true;
  reflectors.instanceMatrix.needsUpdate = true;
  group.add(posts, reflectors);

  return { group, lampMaterial, reflectorMaterial, lampGlowMaterial };
}

function sampleAt(samples: Pose[], distanceM: number): Pose | null {
  if (samples.length === 0) return null;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.distanceM < distanceM) lo = mid + 1;
    else hi = mid;
  }
  return samples[lo] ?? null;
}
