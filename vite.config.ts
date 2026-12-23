import { defineConfig } from 'vite';

export default defineConfig({
  root: 'frontend',
  envDir: '..',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: process.env.MEDIA_WORKER_URL || 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});