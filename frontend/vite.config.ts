import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  // Mode serveur (VITE_API=true) : l'API Laravel est vue à la même adresse que le site,
  // donc le cookie de session reste « même site » (php artisan serve sur le port 8000).
  server: {
    proxy: {
      '/api': { target: process.env.LARAVEL_URL ?? 'http://127.0.0.1:8000', changeOrigin: false },
      '/sanctum': { target: process.env.LARAVEL_URL ?? 'http://127.0.0.1:8000', changeOrigin: false },
    },
  },
  // Mode « demo » : tout est intégré dans un seul fichier (polices comprises)
  build:
    mode === 'demo'
      ? { outDir: 'dist-demo', assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false }
      : undefined,
}));
