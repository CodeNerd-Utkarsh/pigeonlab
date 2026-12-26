import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // `npm run dev:server` serves the API on 5199; Vite proxies to it during development.
    // changeOrigin sends Host: 127.0.0.1:5199, which the server checks. The server allows this dev origin
    // only because `npm run dev:server` sets PIGEONLAB_ALLOWED_ORIGINS.
    proxy: { '/api': { target: 'http://127.0.0.1:5199', changeOrigin: true } },
  },
});
