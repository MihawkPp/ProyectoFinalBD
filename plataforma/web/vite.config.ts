import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

const proxy = {
  '/api': { target: process.env.VITE_GATEWAY_URL ?? 'http://localhost:8080', changeOrigin: false },
};

// En desarrollo la web proxya /api al gateway: mismo origen, así la cookie SameSite=Lax del refresh viaja.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, proxy },
  // `vite preview` (build de producción en local y en CI para Playwright) usa el mismo proxy.
  preview: { port: 4173, proxy },
  build: { sourcemap: false, chunkSizeWarningLimit: 700 },
});
