/// <reference types="vite/client" />

import './styles.css';
import { App } from './app';

const canvas = document.getElementById('scene');

if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('#scene キャンバスが見つかりません');
}

let app: App | null = null;

try {
  app = new App(canvas);
} catch (error) {
  console.error(error);
  const fatal = document.getElementById('fatal');
  const message = document.getElementById('fatal-message');
  if (fatal) fatal.hidden = false;
  if (message) {
    message.textContent =
      'WebGL を初期化できませんでした。GPU 描画に対応したブラウザ（Chrome / Edge / Firefox の最新版）で開いてください。';
  }
  const loading = document.getElementById('loading');
  if (loading) loading.hidden = true;
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app?.dispose();
  });
}
