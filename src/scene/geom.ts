/**
 * シーン構築用の小さな幾何ヘルパー。
 */

import * as THREE from 'three';
import type { Pose } from '../core/course';

/** 進行方向に対する左（川側）の単位ベクトル。 */
export function leftOf(fx: number, fz: number): { x: number; z: number } {
  return { x: fz, z: -fx };
}

/** 姿勢を Three.js の局所座標系（+z=進行方向, +x=左）に合わせて配置する。 */
export function orientToPose(object: THREE.Object3D, pose: Pose): void {
  object.position.set(pose.x, pose.y, pose.z);
  object.rotation.set(0, pose.headingRad, 0);
}

/** 左方向オフセットと高さから世界座標を求める。 */
export function offsetPoint(
  pose: Pose,
  lateral: number,
  height: number,
): { x: number; y: number; z: number } {
  const left = leftOf(pose.fx, pose.fz);
  return {
    x: pose.x + left.x * lateral,
    y: pose.y + height,
    z: pose.z + left.z * lateral,
  };
}

/**
 * コース終端の先へサンプルを延長する。
 * ゴール地点で前方が虚空にならないよう、地形と路面だけを数十m伸ばす。
 */
export function extendBeyondEnd(samples: Pose[], extraM = 50, stepM = 5): Pose[] {
  if (samples.length === 0) return samples;
  const last = samples[samples.length - 1]!;
  const extended = samples.slice();
  const count = Math.floor(extraM / stepM);
  for (let i = 1; i <= count; i++) {
    const d = i * stepM;
    extended.push({
      ...last,
      x: last.x + last.fx * d,
      z: last.z + last.fz * d,
      distanceM: last.distanceM + d,
    });
  }
  return extended;
}

/** 同じマテリアルを共有するメッシュを作る。 */
export function mesh(  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  castShadow = false,
  receiveShadow = false,
): THREE.Mesh {
  const item = new THREE.Mesh(geometry, material);
  item.castShadow = castShadow;
  item.receiveShadow = receiveShadow;
  item.matrixAutoUpdate = false;
  return item;
}

export function disposeObject(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    const asMesh = object as THREE.Mesh;
    if (asMesh.geometry) asMesh.geometry.dispose();
    const material = asMesh.material;
    if (!material) return;
    const list = Array.isArray(material) ? material : [material];
    for (const item of list) {
      for (const key of Object.keys(item)) {
        const value = (item as unknown as Record<string, unknown>)[key];
        if (value instanceof THREE.Texture) textures.add(value);
      }
      item.dispose();
    }
  });
  for (const texture of textures) texture.dispose();
}
