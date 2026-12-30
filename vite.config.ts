import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(__dirname, 'web'),
  publicDir: false,
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'assets/scripts/core'),
      '@configs': path.resolve(__dirname, 'assets/main_bundle/configs'),
      '@assets': path.resolve(__dirname, 'assets'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(__dirname)],
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-web'),
    emptyOutDir: true,
  },
});
