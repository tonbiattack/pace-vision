import * as THREE from 'three';
import { makeCloudTexture } from './textures';

/**
 * 空・星・太陽/月・フォグ・ライトをまとめて扱う。
 * timeOfDay は 0（昼）〜1（夜）で、内部で滑らかに補間する。
 */

interface Palette {
  top: number;
  bottom: number;
  fog: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  stars: number;
}

const DAY: Palette = {
  top: 0x8fc3e6,
  bottom: 0xe3ece4,
  fog: 0xd0e0da,
  fogDensity: 0.00105,
  sunColor: 0xfff3d6,
  sunIntensity: 2.7,
  hemiSky: 0xbdd9ef,
  hemiGround: 0x6b7854,
  hemiIntensity: 0.74,
  stars: 0,
};

const NIGHT: Palette = {
  top: 0x060c18,
  bottom: 0x152437,
  fog: 0x0d1724,
  fogDensity: 0.0022,
  sunColor: 0xbfcdf0,
  sunIntensity: 0.85,
  hemiSky: 0x33405e,
  hemiGround: 0x131a12,
  hemiIntensity: 0.45,
  stars: 0.95,
};

export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;

  private target = 0;
  private current = 0;
  private readonly uniformTop = { value: new THREE.Color(DAY.top) };
  private readonly uniformBottom = { value: new THREE.Color(DAY.bottom) };
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly stars: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly sunSprite: THREE.Sprite;
  private readonly moonSprite: THREE.Sprite;
  private readonly cloudMaterial: THREE.MeshBasicMaterial;
  private readonly clouds: THREE.Mesh[] = [];
  private readonly scene: THREE.Scene;

  private readonly colorA = new THREE.Color();
  private readonly colorB = new THREE.Color();
  private readonly sunDirection = new THREE.Vector3(0.42, 0.74, 0.32).normalize();
  private readonly moonDirection = new THREE.Vector3(-0.55, 0.58, -0.36).normalize();
  private readonly scratch = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group.name = 'sky';
    this.group.renderOrder = -10;

    this.skyMaterial = new THREE.ShaderMaterial({
      depthWrite: false,
      side: THREE.BackSide,
      fog: false,
      uniforms: {
        topColor: this.uniformTop,
        bottomColor: this.uniformBottom,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vDirection;
        void main() {
          float h = clamp(vDirection.y, -1.0, 1.0);
          float t = smoothstep(-0.08, 0.62, h);
          gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
        }
      `,
    });

    const sky = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 20), this.skyMaterial);
    sky.frustumCulled = false;
    this.group.add(sky);

    // 星
    const starPositions = new Float32Array(1500 * 3);
    let seed = 0x1f2e3d;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1500; i += 1) {
      const u = random() * 2 - 1;
      const theta = random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const radius = 1250;
      starPositions[i * 3] = Math.cos(theta) * r * radius;
      starPositions[i * 3 + 1] = Math.abs(u) * radius * 0.9 + 40;
      starPositions[i * 3 + 2] = Math.sin(theta) * r * radius;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starMaterial = new THREE.PointsMaterial({
      color: 0xdfe8ff,
      size: 2.4,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(starGeometry, this.starMaterial);
    this.stars.frustumCulled = false;
    this.group.add(this.stars);

    // 太陽と月
    const glow = makeGlowTexture();
    this.sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color: 0xfff6dd,
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sunSprite.scale.setScalar(120);
    this.sunSprite.position.copy(this.sunDirection).multiplyScalar(1150);
    this.group.add(this.sunSprite);

    this.moonSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color: 0xdbe6ff,
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        opacity: 0,
      }),
    );
    this.moonSprite.scale.setScalar(66);
    this.moonSprite.position.copy(this.moonDirection).multiplyScalar(1150);
    this.group.add(this.moonSprite);

    // 雲の層（カメラの上空に薄い板を何枚か置く）
    this.cloudMaterial = new THREE.MeshBasicMaterial({
      map: makeCloudTexture(),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const cloudGeometry = new THREE.PlaneGeometry(1, 1);
    const cloudRandom = (() => {
      let seed = 0x51ce;
      return () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    })();
    for (let i = 0; i < 7; i += 1) {
      const cloud = new THREE.Mesh(cloudGeometry, this.cloudMaterial);
      cloud.rotation.x = -Math.PI / 2;
      cloud.position.set(
        (cloudRandom() - 0.5) * 1200,
        150 + cloudRandom() * 90,
        (cloudRandom() - 0.5) * 1200,
      );
      const scale = 220 + cloudRandom() * 260;
      cloud.scale.set(scale, scale * (0.55 + cloudRandom() * 0.25), 1);
      cloud.renderOrder = -9;
      this.clouds.push(cloud);
      this.group.add(cloud);
    }

    scene.add(this.group);

    // ライト
    this.sun = new THREE.DirectionalLight(DAY.sunColor, DAY.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -80;
    this.sun.shadow.camera.right = 80;
    this.sun.shadow.camera.top = 80;
    this.sun.shadow.camera.bottom = -80;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 320;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity);
    scene.add(this.hemi);

    scene.fog = new THREE.FogExp2(DAY.fog, DAY.fogDensity);
    this.apply();
  }

  get timeOfDay(): number {
    return this.current;
  }

  setTimeOfDay(value: number): void {
    this.target = Math.min(1, Math.max(0, value));
  }

  update(dt: number, focus: THREE.Vector3): number {
    const t = Math.min(1, dt * 1.4);
    this.current += (this.target - this.current) * t;
    if (Math.abs(this.target - this.current) < 0.0005) this.current = this.target;
    this.apply();
    this.group.position.copy(focus);
    this.sun.target.position.set(focus.x, 0, focus.z);
    this.sun.position.copy(focus).addScaledVector(this.sunDirection, 130);
    this.sun.target.updateMatrixWorld();

    for (const cloud of this.clouds) {
      cloud.position.x += dt * 1.6;
      if (cloud.position.x > 780) cloud.position.x = -780;
    }

    return this.current;
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.scene.remove(this.sun);
    this.scene.remove(this.sun.target);
    this.scene.remove(this.hemi);
    this.scene.fog = null;
    this.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material;
      if (!material) return;
      const list = Array.isArray(material) ? material : [material];
      for (const item of list) {
        interpolateTextures(item, (texture) => texture.dispose());
        item.dispose();
      }
    });
    this.skyMaterial.dispose();
  }

  private apply(): void {
    const night = this.current;
    const eased = night * night * (3 - 2 * night);

    this.uniformTop.value.copy(this.colorA.setHex(DAY.top)).lerp(this.colorB.setHex(NIGHT.top), eased);
    this.uniformBottom.value
      .copy(this.colorA.setHex(DAY.bottom))
      .lerp(this.colorB.setHex(NIGHT.bottom), eased);

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.colorA.setHex(DAY.fog)).lerp(this.colorB.setHex(NIGHT.fog), eased);
    fog.density = DAY.fogDensity + (NIGHT.fogDensity - DAY.fogDensity) * eased;

    this.sun.color.copy(this.colorA.setHex(DAY.sunColor)).lerp(this.colorB.setHex(NIGHT.sunColor), eased);
    this.sun.intensity = DAY.sunIntensity + (NIGHT.sunIntensity - DAY.sunIntensity) * eased;

    this.hemi.color.copy(this.colorA.setHex(DAY.hemiSky)).lerp(this.colorB.setHex(NIGHT.hemiSky), eased);
    this.hemi.groundColor
      .copy(this.colorA.setHex(DAY.hemiGround))
      .lerp(this.colorB.setHex(NIGHT.hemiGround), eased);
    this.hemi.intensity = DAY.hemiIntensity + (NIGHT.hemiIntensity - DAY.hemiIntensity) * eased;

    this.starMaterial.opacity = DAY.stars + (NIGHT.stars - DAY.stars) * eased;

    const sunMaterial = this.sunSprite.material as THREE.SpriteMaterial;
    sunMaterial.opacity = Math.max(0, 1 - eased * 1.6);
    const moonMaterial = this.moonSprite.material as THREE.SpriteMaterial;
    moonMaterial.opacity = Math.max(0, eased * 1.4 - 0.25);

    this.cloudMaterial.opacity = 0.52 * (1 - eased * 0.88);
    this.cloudMaterial.color
      .copy(this.colorA.setHex(0xffffff))
      .lerp(this.colorB.setHex(0x1b2636), eased);

    this.scratch.copy(this.sunDirection);
    this.sunSprite.position.copy(this.scratch).multiplyScalar(1150);
    this.scratch.copy(this.moonDirection);
    this.moonSprite.position.copy(this.scratch).multiplyScalar(1150);
  }
}

function interpolateTextures(material: THREE.Material, callback: (texture: THREE.Texture) => void): void {
  for (const key of Object.keys(material)) {
    const value = (material as unknown as Record<string, unknown>)[key];
    if (value instanceof THREE.Texture) callback(value);
  }
}

function makeGlowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.22, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
