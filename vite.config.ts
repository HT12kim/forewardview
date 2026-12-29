import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  cacheDir: mode === 'browser-test' ? 'node_modules/.vite-browser-test' : 'node_modules/.vite',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 8787}` },
  },
}));
