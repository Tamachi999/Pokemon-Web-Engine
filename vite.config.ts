import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    target: 'es2022',
    // Phaser es un motor completo; un aviso de tamano no aporta valor aqui.
    chunkSizeWarningLimit: 2000,
  },
});
