import { defineConfig } from 'vite';

// GitHub Pages などサブパス配信でも動くよう、成果物の参照は相対パスにする。
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      // エディタが作る一時ファイルを監視すると Windows で EBUSY になるため除外する
      ignored: [/\.tmpdir/, /\.tmp$/, '**/dist/**', '**/node_modules/**'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 800,
  },
});
