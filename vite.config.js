import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  build: {
    outDir: 'dist',
    cssMinify: true,
    sourcemap: false
  },
  server: {
    port: 5173,
    host: true
  }
});
