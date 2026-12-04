import * as THREE from 'three';
import type { Course } from '../core/course';
import { disposeObject } from './geom';
import { buildLandmarks } from './landmarks';
import { buildProps } from './props';
import { buildRoad } from './road';
import { Sky } from './sky';
import { buildTerrain } from './terrain';

/**
 * コース1本ぶんの3D世界（地形・路面・周辺物・空）を組み立て、
 * 昼夜と列車のアニメーションを更新する。
 */
export class World {
  readonly root = new THREE.Group();
  readonly sky: Sky;

  private readonly course: Course;
  private readonly landmarkUpdate: (elapsedSec: number) => void;
  private readonly lampMaterial: THREE.MeshStandardMaterial;
  private readonly reflectorMaterial: THREE.MeshStandardMaterial;
  private readonly lampGlowMaterial: THREE.PointsMaterial;
  private elapsedSec = 0;

  constructor(scene: THREE.Scene, course: Course) {
    this.course = course;
    this.root.name = `world:${course.id}`;

    this.sky = new Sky(scene);

    const terrain = buildTerrain(course);
    this.root.add(terrain.group);

    const road = buildRoad(course);
    this.root.add(road);

    const props = buildProps(course, terrain.heightAt);
    this.root.add(props.group);
    this.lampMaterial = props.lampMaterial;
    this.reflectorMaterial = props.reflectorMaterial;
    this.lampGlowMaterial = props.lampGlowMaterial;

    const landmarks = buildLandmarks(course);
    this.root.add(landmarks.group);
    this.landmarkUpdate = landmarks.update;

    scene.add(this.root);
  }

  get distanceM(): number {
    return this.course.totalDistanceM;
  }

  setTimeOfDay(value: number): void {
    this.sky.setTimeOfDay(value);
  }

  update(dt: number, focus: THREE.Vector3, running: boolean): void {
    if (running) this.elapsedSec += dt;

    const night = this.sky.update(dt, focus);
    const lampPower = Math.max(0, (night - 0.28) / 0.72) ** 1.4;
    this.lampMaterial.emissiveIntensity = lampPower * 2.6;
    this.reflectorMaterial.emissiveIntensity = lampPower * 2.2;
    this.lampGlowMaterial.opacity = lampPower * 0.85;

    this.landmarkUpdate(this.elapsedSec);
  }

  dispose(): void {
    disposeObject(this.root);
    this.root.removeFromParent();
    this.root.clear();
    this.sky.dispose();
  }
}
