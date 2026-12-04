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

function makeNoiseTexture(
  size: number,
  base: string,
  options: {
    dots?: number;
    dotColors?: string[];
    lines?: number;
    lineColor?: string;
    seed?: number;
    decorate?: (ctx: CanvasRenderingContext2D, random: () => number) => void;
  },
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const random = mulberry32(options.seed ?? 7);
  const colors = options.dotColors ?? ['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.12)'];
  const dots = options.dots ?? 6000;
  for (let i = 0; i < dots; i += 1) {
    ctx.fillStyle = colors[Math.floor(random() * colors.length)]!;
    const w = 1 + random() * 2.6;
    ctx.fillRect(random() * size, random() * size, w, w);
  }

  if (options.lines) {
    ctx.strokeStyle = options.lineColor ?? 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    for (let y = 0; y < size; y += options.lines) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      ctx.stroke();
    }
  }

  options.decorate?.(ctx, random);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** 河川敷の草地。色ムラと短い草の線を入れる。 */
export function makeGrassTexture(): THREE.CanvasTexture {
  return makeNoiseTexture(256, '#5f7c43', {
    dots: 7200,
    dotColors: ['rgba(126,156,86,0.55)', 'rgba(58,82,42,0.5)', 'rgba(96,124,66,0.45)'],
    seed: 11,
    decorate: (ctx, random) => {
      for (let i = 0; i < 1400; i += 1) {
        const x = random() * 256;
        const y = random() * 256;
        ctx.strokeStyle = random() > 0.5 ? 'rgba(140,168,96,0.35)' : 'rgba(50,72,36,0.35)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (random() - 0.5) * 3, y - 2 - random() * 3);
        ctx.stroke();
      }
    },
  });
}

/** 路肩・裸地の土。 */
export function makeDirtTexture(): THREE.CanvasTexture {
  return makeNoiseTexture(256, '#6d5c47', {
    dots: 6400,
    dotColors: ['rgba(146,124,94,0.5)', 'rgba(74,60,44,0.55)', 'rgba(112,94,70,0.4)'],
    seed: 23,
  });
}

/** 河原の砂利。 */
export function makeGravelTexture(): THREE.CanvasTexture {
  return makeNoiseTexture(256, '#8c887c', {
    dots: 9000,
    dotColors: ['rgba(196,192,180,0.55)', 'rgba(104,100,92,0.55)', 'rgba(150,146,134,0.45)'],
    seed: 31,
    decorate: (ctx, random) => {
      for (let i = 0; i < 900; i += 1) {
        const x = random() * 256;
        const y = random() * 256;
        const r = 1 + random() * 2.4;
        ctx.fillStyle = random() > 0.5 ? 'rgba(206,202,190,0.5)' : 'rgba(96,92,84,0.45)';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.7, random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  });
}

/** 市街地の舗装・地面。 */
export function makeUrbanTexture(): THREE.CanvasTexture {
  return makeNoiseTexture(256, '#6f7269', {
    dots: 4200,
    dotColors: ['rgba(178,180,172,0.4)', 'rgba(70,72,68,0.4)'],
    lines: 64,
    lineColor: 'rgba(50,52,50,0.22)',
    seed: 41,
  });
}

/** 建物の壁（窓グリッド入り）。 */
export function makeFacadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');

  ctx.fillStyle = '#b7b2a6';
  ctx.fillRect(0, 0, size, size);
  const random = mulberry32(53);
  for (let i = 0; i < 2600; i += 1) {
    const shade = 150 + Math.floor(random() * 60);
    ctx.fillStyle = `rgba(${shade},${shade - 2},${shade - 10},0.35)`;
    ctx.fillRect(random() * size, random() * size, 2, 2);
  }

  const cols = 4;
  const rows = 5;
  const padX = 14;
  const padY = 12;
  const cellW = (size - padX * 2) / cols;
  const cellH = (size - padY * 2) / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = padX + col * cellW + 6;
      const y = padY + row * cellH + 8;
      const w = cellW - 12;
      const h = cellH - 18;
      ctx.fillStyle = random() > 0.86 ? 'rgba(226,214,178,0.9)' : 'rgba(58,72,82,0.92)';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x, y, w, 2);
    }
  }
  ctx.fillStyle = 'rgba(60,58,52,0.22)';
  for (let row = 1; row < rows; row += 1) {
    ctx.fillRect(0, padY + row * cellH - 3, size, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** 夜に光る窓だけを白で抜き出したマスク（emissiveMap 用）。 */
export function makeWindowMaskTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const random = mulberry32(53);
  const cols = 4;
  const rows = 5;
  const padX = 14;
  const padY = 12;
  const cellW = (size - padX * 2) / cols;
  const cellH = (size - padY * 2) / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = padX + col * cellW + 6;
      const y = padY + row * cellH + 8;
      const w = cellW - 12;
      const h = cellH - 18;
      if (random() > 0.34) {
        ctx.fillStyle = random() > 0.5 ? '#ffe6b8' : '#dce6ff';
        ctx.fillRect(x, y, w, h);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** 雲のレイヤー用のふわっとした白い塊。 */
export function makeCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  ctx.clearRect(0, 0, size, size);

  const random = mulberry32(67);
  for (let i = 0; i < 26; i += 1) {
    const x = 40 + random() * (size - 80);
    const y = 70 + random() * (size - 140);
    const r = 24 + random() * 58;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, 'rgba(255,255,255,0.5)');
    gradient.addColorStop(0.55, 'rgba(248,250,252,0.22)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** 水面の法線マップ（正弦波の重ね合わせ）。 */
export function makeWaterNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  const image = ctx.createImageData(size, size);
  const height = (x: number, y: number) =>
    Math.sin(x * 0.09 + y * 0.02) * 0.6 + Math.sin((x + y) * 0.05) * 0.5 + Math.sin(y * 0.13) * 0.4;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      let nx = -dx;
      let ny = -dy;
      const nz = 1.6;
      const length = Math.hypot(nx, ny, nz);
      nx /= length;
      ny /= length;
      const index = (y * size + x) * 4;
      image.data[index] = Math.round((nx * 0.5 + 0.5) * 255);
      image.data[index + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      image.data[index + 2] = Math.round(((nz / length) * 0.5 + 0.5) * 255);
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** 遠景の山並み用の単色テクスチャは使わず、頂点色で表現する。 */
export function disposeTexture(texture: THREE.Texture | null | undefined): void {
  texture?.dispose();
}
