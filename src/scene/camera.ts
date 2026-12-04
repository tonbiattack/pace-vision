import * as THREE from 'three';
import type { Pose } from '../core/course';

export interface CameraSettings {
  /** 基準の垂直画角（度） */
  fov: number;
  /** 走行に合わせた弱い上下動 */
  bob: boolean;
  /** 速いほど画角を広げる誇張演出（既定オフ） */
  exaggeration: boolean;
}

/**
 * 走者の目線に追従する一人称カメラ。
 * 位置と注視点を指数スムージングし、上下動と画角だけで速度感を出す。
 */
export class RunnerCamera {
  readonly camera: THREE.PerspectiveCamera;
  readonly settings: CameraSettings = { fov: 68, bob: true, exaggeration: false };
  readonly eyeHeight = 1.6;

  private bobPhase = 0;
  private currentFov: number;
  private readonly lookTarget = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private initialized = false;
  private snapRequested = true;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.1, 2600);
    this.currentFov = 68;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  requestSnap(): void {
    this.snapRequested = true;
  }

  update(
    dt: number,
    pose: Pose,
    ahead: Pose | null,
    speedMps: number,
    movedM: number,
  ): void {
    const snap = this.snapRequested;
    this.snapRequested = false;

    const bobAmplitude = this.settings.bob ? Math.min(0.042, 0.012 + speedMps * 0.0075) : 0;
    if (this.settings.bob && movedM > 0) {
      this.bobPhase += movedM * ((Math.PI * 2) / 2.8);
    }
    const bob = this.settings.bob ? Math.sin(this.bobPhase * 2) * bobAmplitude : 0;

    this.desiredPosition.set(pose.x, pose.y + this.eyeHeight + bob, pose.z);

    if (ahead) {
      this.desiredLook.set(ahead.x, ahead.y + this.eyeHeight * 0.96, ahead.z);
    } else {
      this.desiredLook.set(
        pose.x + pose.fx * 24,
        pose.y + this.eyeHeight * 0.92,
        pose.z + pose.fz * 24,
      );
    }

    const positionDamping = snap ? 1 : 1 - Math.exp(-dt * 9);
    const lookDamping = snap ? 1 : 1 - Math.exp(-dt * 6);

    if (!this.initialized || snap) {
      this.camera.position.copy(this.desiredPosition);
      this.lookTarget.copy(this.desiredLook);
      this.initialized = true;
    } else {
      this.camera.position.lerp(this.desiredPosition, positionDamping);
      this.lookTarget.lerp(this.desiredLook, lookDamping);
    }

    this.camera.lookAt(this.lookTarget);

    if (this.settings.bob) {
      this.camera.rotateZ(Math.sin(this.bobPhase) * bobAmplitude * 0.14);
    }

    const exaggeration = this.settings.exaggeration
      ? Math.max(0, Math.min(14, (speedMps - 2.8) * 6.5))
      : 0;
    const targetFov = this.settings.fov + exaggeration;
    this.currentFov += (targetFov - this.currentFov) * (snap ? 1 : 1 - Math.exp(-dt * 3));

    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
