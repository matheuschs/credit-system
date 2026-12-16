import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const proxy = { '/api': { target: 'http://localhost:3001', rewrite: (p) => p.replace(/^\/api/, '') } };
export default defineConfig({ plugins: [react()], server: { proxy }, preview: { proxy } });
