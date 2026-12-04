import * as THREE from 'three';
import { poseAt } from '../core/course';
import type { Course, Landmark, Pose } from '../core/course';
import { makeBannerTexture, makeLabelTexture } from './textures';

export interface LandmarksResult {
  group: THREE.Group;
  /** 新幹線の列車を経過時間で動かす */
  update: (elapsedSec: number) => void;
}

/**
 * コース上の目印（橋・新幹線高架・河川敷グラウンド・スタート/ゴール）。
 * 距離は course.landmarks の distanceM に従う。heightAt は地形の高さ。
 */
export function buildLandmarks(
  course: Course,
  heightAt: (lateral: number) => number,
): LandmarksResult {
  const group = new THREE.Group();
  group.name = 'landmarks';

  const trains: { group: THREE.Group; offset: number }[] = [];
  const signMaterialCache = new Map<string, THREE.SpriteMaterial>();

  const addSign = (landmark: Landmark, accent: string) => {
    if (landmark.type === 'start' || landmark.type === 'goal') return;
    // スタート直後はアーチと重なって視界を塞ぐため、看板を出さない
    if (landmark.distanceM < 40) return;
    const at = landmark.distanceM > 12 ? landmark.distanceM - 7 : landmark.distanceM + 9;
    const pose = poseAt(course, at);
    if (!pose) return;

    const key = `${landmark.name}:${accent}`;
    let material = signMaterialCache.get(key);
    if (!material) {
      const texture = makeLabelTexture(landmark.name, {
        width: 512,
        height: 128,
        background: '#10161a',
        color: '#f2f6ee',
        accent,
        fontSize: 46,
      });
      material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
      signMaterialCache.set(key, material);
    }

    const holder = new THREE.Group();
    holder.position.set(pose.x, pose.y, pose.z);
    holder.rotation.y = pose.headingRad;

    const postMaterial = new THREE.MeshStandardMaterial({ color: 0x39403f, roughness: 0.8, metalness: 0.2 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.9, 5), postMaterial);
    post.position.set(-4.3, 1.0, 0);
    holder.add(post);

    const sprite = new THREE.Sprite(material);
    sprite.position.set(-4.3, 2.45, 0);
    sprite.scale.set(4.3, 1.075, 1);
    holder.add(sprite);

    group.add(holder);
  };

  // --------------------------------------------------------------- 橋・高架
  for (const landmark of course.landmarks) {
    if (landmark.type === 'bridge') {
      const pose = poseAt(course, landmark.distanceM);
      if (!pose) continue;
      const accent = landmark.name.includes('丸子') ? '#7fb4dc' : '#8fbfa2';
      const bridge = buildBridge(landmark.name, accent, heightAt);
      attach(pose, bridge);
      group.add(bridge);
      addSign(landmark, accent);
    } else if (landmark.type === 'shinkansen') {
      const pose = poseAt(course, landmark.distanceM);
      if (!pose) continue;
      const viaduct = buildViaduct(heightAt);
      attach(pose, viaduct.group);
      trains.push({ group: viaduct.train, offset: viaduct.offset });
      group.add(viaduct.group);
      addSign(landmark, '#e2e8ef');
    } else if (landmark.type === 'park') {
      const pose = poseAt(course, landmark.distanceM);
      if (!pose) continue;
      const park = buildPark(heightAt(43) - pose.y);
      attach(pose, park);
      group.add(park);
      addSign(landmark, '#b6f36b');
    }
  }

  // ------------------------------------------------------- スタート/ゴール
  const startAt = Math.min(7, Math.max(3, course.totalDistanceM * 0.01));
  const startPose = poseAt(course, startAt);
  if (startPose) {
    const arch = buildArch('START', 'スタート', '#b6f36b');
    attach(startPose, arch);
    group.add(arch);
  }

  const goalPose = poseAt(course, Math.max(0, course.totalDistanceM - 1.5));
  if (goalPose) {
    const arch = buildArch('GOAL', 'ゴール', '#f5f0a0');
    attach(goalPose, arch);
    group.add(arch);

    const lineMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f2dd, roughness: 0.7 });
    const line = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.08, 0.5), lineMaterial);
    line.position.set(goalPose.x, goalPose.y + 0.09, goalPose.z);
    line.rotation.y = goalPose.headingRad;
    group.add(line);
  }

  // --------------------------------------------------------------- 距離標識
  for (let d = 500; d < course.totalDistanceM - 30; d += 500) {
    const pose = poseAt(course, d);
    if (!pose) continue;
    const holder = new THREE.Group();
    holder.position.set(pose.x, pose.y, pose.z);
    holder.rotation.y = pose.headingRad;

    const postMaterial = new THREE.MeshStandardMaterial({ color: 0xdadad0, roughness: 0.7 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.4, 5), postMaterial);
    post.position.set(-3.9, 0.7, 0);
    holder.add(post);

    const km = (d / 1000).toFixed(1);
    const texture = makeLabelTexture(`${km} km`, {
      width: 256,
      height: 96,
      background: '#e8e8dc',
      color: '#1e2420',
      accent: '#b6f36b',
      fontSize: 52,
    });
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    sprite.position.set(-3.9, 1.62, 0);
    sprite.scale.set(1.7, 0.64, 1);
    holder.add(sprite);
    group.add(holder);
  }

  const update = (elapsedSec: number) => {
    for (const train of trains) {
      const cycle = 18;
      const t = (elapsedSec + train.offset) % cycle;
      const moving = t < 11;
      train.group.visible = moving;
      if (!moving) continue;
      const p = t / 11;
      // 左岸（+x）から右岸（-x）へ。加減速風に少しだけイージング。
      const eased = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      train.group.position.x = 380 - eased * 460;
    }
  };

  return { group, update };
}

function attach(pose: Pose, object: THREE.Object3D): void {
  object.position.set(pose.x, pose.y, pose.z);
  object.rotation.y = pose.headingRad;
}

function buildBridge(name: string, accent: string, heightAt: (lateral: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = `bridge:${name}`;

  const deckMaterial = new THREE.MeshStandardMaterial({ color: 0x777d7c, roughness: 0.85 });
  const steelMaterial = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.65, metalness: 0.25 });
  const pierMaterial = new THREE.MeshStandardMaterial({ color: 0xa3a299, roughness: 0.92 });

  // 川を横断する橋。走路（lateral 0）の上をくぐらせ、対岸まで架ける。
  const span = 400;
  const start = -40;
  const deckY = 6.2;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.8, 7.0), deckMaterial);
  deck.position.set(start + span / 2, deckY, 0);
  deck.receiveShadow = true;
  group.add(deck);

  for (const side of [-1, 1]) {
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(span, 1.0, 0.28), steelMaterial);
    parapet.position.set(start + span / 2, deckY + 0.82, side * 3.36);
    group.add(parapet);
  }

  for (const x of [20, 70, 120, 170, 220, 270, 320, 360]) {
    const base = heightAt(x) - 0.6;
    const height = deckY - 0.4 - base;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, height, 4.2), pierMaterial);
    pier.position.set(x, base + height / 2, 0);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.5, 4.8), pierMaterial);
    cap.position.set(x, deckY - 0.55, 0);
    group.add(cap);
  }

  const abutmentBase = heightAt(start);
  const abutment = new THREE.Mesh(new THREE.BoxGeometry(10, 5.6, 8.4), pierMaterial);
  abutment.position.set(start, abutmentBase + 2.8, 0);
  abutment.castShadow = true;
  group.add(abutment);

  // 橋名板（走路側から見える位置）
  const texture = makeLabelTexture(name, {
    width: 512,
    height: 128,
    background: '#20282a',
    color: '#eaf2e6',
    accent,
    fontSize: 52,
  });
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(5.4, 1.35),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }),
  );
  plate.position.set(0, deckY + 0.05, 3.52);
  group.add(plate);

  return group;
}

function buildViaduct(heightAt: (lateral: number) => number): {
  group: THREE.Group;
  train: THREE.Group;
  offset: number;
} {
  const group = new THREE.Group();
  group.name = 'shinkansen';

  const concrete = new THREE.MeshStandardMaterial({ color: 0xa4a59d, roughness: 0.92 });
  const deckLength = 460;
  const deckCenter = 160;
  const deckTop = 12.6;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLength, 1.6, 9.4), concrete);
  deck.position.set(deckCenter, deckTop, 0);
  deck.castShadow = true;
  group.add(deck);

  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(deckLength, 1.6, 0.4), concrete);
    wall.position.set(deckCenter, deckTop + 1.5, side * 4.5);
    group.add(wall);
  }

  for (const x of [-40, 10, 60, 110, 160, 210, 260, 310, 360]) {
    const base = heightAt(x) - 0.5;
    const height = deckTop - 0.8 - base;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(3.6, height, 4.6), concrete);
    pier.position.set(x, base + height / 2, 0);
    pier.castShadow = true;
    group.add(pier);
  }

  const train = new THREE.Group();
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xeef2f4, roughness: 0.4, metalness: 0.2 });
  const stripeMaterial = new THREE.MeshStandardMaterial({ color: 0x2f6fb5, roughness: 0.5 });
  const windowMaterial = new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.3, metalness: 0.5 });

  for (let i = 0; i < 4; i += 1) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(24, 2.6, 3.3), bodyMaterial);
    body.position.set(i * 24.4 - 36, deckTop + 2.7, 0);
    train.add(body);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(24, 0.22, 3.34), stripeMaterial);
    stripe.position.set(i * 24.4 - 36, deckTop + 2.5, 0);
    train.add(stripe);

    const windows = new THREE.Mesh(new THREE.BoxGeometry(19, 0.5, 3.36), windowMaterial);
    windows.position.set(i * 24.4 - 36, deckTop + 3.3, 0);
    train.add(windows);
  }

  train.position.set(380, 0, 0);
  train.visible = false;
  group.add(train);

  return { group, train, offset: 0 };
}

function buildPark(groundY: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'park';

  const fieldMaterial = new THREE.MeshStandardMaterial({ color: 0x6e8f4b, roughness: 1 });
  const lineMaterial = new THREE.MeshStandardMaterial({ color: 0xdfe4ce, roughness: 0.9 });
  const goalMaterial = new THREE.MeshStandardMaterial({ color: 0xe8ece4, roughness: 0.6 });

  // 河川敷の平坦面（lateral 26〜60）に沿って、走路と平行に置く。
  const field = new THREE.Mesh(new THREE.BoxGeometry(34, 0.06, 56), fieldMaterial);
  field.position.set(43, groundY + 0.03, 0);
  field.receiveShadow = true;
  group.add(field);

  for (const z of [-8, 8]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(34, 0.02, 0.18), lineMaterial);
    line.position.set(43, groundY + 0.08, z);
    group.add(line);
  }

  for (const z of [-26, 26]) {
    const goal = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 0.18), goalMaterial);
    bar.position.set(0, 2.1, 0);
    goal.add(bar);
    for (const dx of [-2.1, 2.1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.1, 0.18), goalMaterial);
      post.position.set(dx, 1.05, 0);
      goal.add(post);
    }
    goal.position.set(43, groundY, z);
    group.add(goal);
  }

  // ベンチ
  const benchMaterial = new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 0.95 });
  for (const z of [-6, 6]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.42, 0.5), benchMaterial);
    bench.position.set(34, groundY + 0.5, z);
    bench.castShadow = true;
    group.add(bench);
  }

  return group;
}

function buildArch(title: string, subtitle: string, accent: string): THREE.Group {
  const group = new THREE.Group();
  group.name = `arch:${title}`;

  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x27302e, roughness: 0.7, metalness: 0.3 });
  for (const x of [-3.4, 3.4]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.34, 4.4, 0.34), frameMaterial);
    leg.position.set(x, 2.2, 0);
    leg.castShadow = true;
    group.add(leg);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.34, 0.34), frameMaterial);
  beam.position.set(0, 4.35, 0);
  beam.castShadow = true;
  group.add(beam);

  const texture = makeBannerTexture(title, subtitle, accent);
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.15),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }),
  );
  banner.position.set(0, 3.55, 0);
  // 走者側（手前）から文字が正しく読める向きに合わせる
  banner.rotation.y = Math.PI;
  group.add(banner);

  return group;
}
