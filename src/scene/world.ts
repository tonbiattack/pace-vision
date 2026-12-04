import * as THREE from 'three';
import type { Course } from '../core/course';
import { disposeObject } from './geom';
import { buildLandmarks } from './landmarks';
import { buildOsmBuildings } from './osm-buildings';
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
  private readonly osmMaterial: THREE.MeshStandardMaterial | null;
  private readonly water: THREE.Mesh | null;
  private elapsedSec = 0;

  constructor(scene: THREE.Scene, course: Course) {
    this.course = course;
    this.root.name = `world:${course.id}`;

    this.sky = new Sky(scene);

    const terrain = buildTerrain(course);
    this.root.add(terrain.group);
    this.water = terrain.water;

    const road = buildRoad(course);
    this.root.add(road);

    const props = buildProps(course, terrain.heightAt);
    this.root.add(props.group);
    this.lampMaterial = props.lampMaterial;
    this.reflectorMaterial = props.reflectorMaterial;
    this.lampGlowMaterial = props.lampGlowMaterial;

    // 河川敷は OSM の実フットプリントで市街地を作る
    if (course.environment === 'riverside') {
      const osm = buildOsmBuildings(course);
      this.root.add(osm.group);
      this.osmMaterial = osm.material;
    } else {
      this.osmMaterial = null;
    }

    const landmarks = buildLandmarks(course, terrain.heightAt);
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
    if (this.osmMaterial) this.osmMaterial.emissiveIntensity = lampPower * 0.62;

    if (this.water) {
      const material = this.water.material as THREE.MeshStandardMaterial;
      if (material.normalMap) {
        material.normalMap.offset.x += dt * 0.006;
        material.normalMap.offset.y += dt * 0.003;
      }
    }

    this.landmarkUpdate(this.elapsedSec);
  }

  dispose(): void {
    disposeObject(this.root);
    this.root.removeFromParent();
    this.root.clear();
    this.sky.dispose();
  }
}
