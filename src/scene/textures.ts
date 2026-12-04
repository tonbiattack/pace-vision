/**
 * 手続き的に生成するテクスチャ（画像ファイルを持たない）。
 */

import * as THREE from 'three';

/** 再現性のある乱数（mulberry32）。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** アスファルトの細かなノイズ。走路の速度感を出すために使う。 */
export function makeAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(0, 0, size, size);

  const random = mulberry32(42);
  for (let i = 0; i < 5200; i++) {
    const x = random() * size;
    const y = random() * size;
    const shade = 44 + Math.floor(random() * 34);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 4},0.55)`;
    ctx.fillRect(x, y, 1 + random() * 1.6, 1 + random() * 1.6);
  }

  // 横方向のうっすらした継ぎ目
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let y = 0; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export interface LabelOptions {
  width?: number;
  height?: number;
  background?: string;
  color?: string;
  accent?: string;
  fontSize?: number;
  subText?: string;
}

/** 看板・スプライト用のラベル画像。 */
export function makeLabelTexture(text: string, options: LabelOptions = {}): THREE.CanvasTexture {
  const width = options.width ?? 512;
  const height = options.height ?? 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  ctx.clearRect(0, 0, width, height);
  const radius = 18;
  ctx.fillStyle = options.background ?? 'rgba(8, 12, 18, 0.78)';
  ctx.beginPath();
  ctx.roundRect(2, 2, width - 4, height - 4, radius);
  ctx.fill();

  ctx.strokeStyle = options.accent ?? 'rgba(182, 243, 107, 0.9)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = options.color ?? '#f4f7f2';
  ctx.font = `700 ${options.fontSize ?? 48}px "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (options.subText) {
    ctx.fillText(text, width / 2, height * 0.38);
    ctx.fillStyle = 'rgba(244, 247, 242, 0.72)';
    ctx.font = `500 26px "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    ctx.fillText(options.subText, width / 2, height * 0.74);
  } else {
    ctx.fillText(text, width / 2, height / 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** スタート／ゴールの横断幕。 */
export function makeBannerTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
  const width = 1024;
  const height = 160;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  ctx.fillStyle = '#10151b';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 14, height);
  ctx.fillRect(width - 14, 0, 14, height);

  ctx.fillStyle = '#f7faf4';
  ctx.font = '800 76px "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 52, height * 0.44);

  ctx.fillStyle = accent;
  ctx.font = '600 34px "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif';
  ctx.fillText(subtitle, 56, height * 0.79);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** 夜の街灯・反射板のにじみ用の放射グラデーション。 */
export function makeGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 244, 214, 1)');
  gradient.addColorStop(0.22, 'rgba(255, 226, 168, 0.72)');
  gradient.addColorStop(0.55, 'rgba(255, 206, 140, 0.2)');
  gradient.addColorStop(1, 'rgba(255, 200, 130, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** 遠景の山並み用の単色テクスチャは使わず、頂点色で表現する。 */
export function disposeTexture(texture: THREE.Texture | null | undefined): void {
  texture?.dispose();
}
