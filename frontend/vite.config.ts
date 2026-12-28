import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const proxy = {
  '/api': {
    target: process.env.ROUTE_API_TARGET ?? 'http://localhost:3000',
    rewrite: (path: string) => path.startsWith('/api/auth/') ? path : path.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
