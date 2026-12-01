import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 43210,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 43211,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
