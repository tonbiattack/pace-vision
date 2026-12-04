import * as THREE from 'three';
import { resampleCourse } from '../core/course';
import type { Course, Pose } from '../core/course';
import { leftOf, extendBeyondEnd } from './geom';
import { makeAsphaltTexture } from './textures';

/**
 * 走行路面。地形の上に薄く重ねる帯状メッシュと、
 * 縁の白線・路面のアスファルトテクスチャをまとめて作る。
 */
export function buildRoad(course: Course, stepM = 5): THREE.Group {
  const group = new THREE.Group();
  group.name = 'road';

  const samples = extendBeyondEnd(resampleCourse(course, stepM), 60, stepM);
  const halfWidth = 2.2;

  const asphalt = makeAsphaltTexture();
  asphalt.repeat.set(1, 40);
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: asphalt,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const roadGeometry = buildRibbon(samples, -halfWidth, halfWidth, 0.055, 6);
  const road = new THREE.Mesh(roadGeometry, roadMaterial);
  road.receiveShadow = true;
  road.matrixAutoUpdate = false;
  road.updateMatrix();
  road.name = 'road-surface';
  group.add(road);

  const lineMaterial = new THREE.MeshStandardMaterial({
    color: 0xe8e8dc,
    roughness: 0.7,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  for (const lateral of [-1.92, 1.92]) {
    const lineGeometry = buildRibbon(samples, lateral - 0.06, lateral + 0.06, 0.07, 6);
    const line = new THREE.Mesh(lineGeometry, lineMaterial);
    line.receiveShadow = true;
    line.matrixAutoUpdate = false;
    line.updateMatrix();
    group.add(line);
  }

  return group;
}

function buildRibbon(samples: Pose[], l0: number, l1: number, y: number, metersPerUv: number): THREE.BufferGeometry {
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
        const v = pose.distanceM / metersPerUv;
        positions.push(pose.x + left.x * l0, pose.y + y, pose.z + left.z * l0);
        positions.push(pose.x + left.x * l1, pose.y + y, pose.z + left.z * l1);
        uvs.push(0, v, 1, v);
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
