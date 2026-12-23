import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // `npm run dev:server` serves the API on 5199; Vite proxies to it during development.
    proxy: { '/api': 'http://127.0.0.1:5199' },
  },
});
