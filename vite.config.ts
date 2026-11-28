import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const server = process.env.ROULETTE_SERVER ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [preact()],
  server: {
    host: true,
    proxy: {
      '/api': server,
      '/ws': { target: server.replace(/^http/, 'ws'), ws: true },
    },
  },
  preview: {
    proxy: {
      '/api': server,
      '/ws': { target: server.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
