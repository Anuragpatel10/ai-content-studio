import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.API_URL || 'http://127.0.0.1:4000';
// Keep the browser's Host header: the server compares it with Origin to refuse other websites.
const target = { target: api, changeOrigin: false };
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: Object.fromEntries(['/api', '/uploads', '/audio', '/movie-files'].map((p) => [p, target])) },
});
