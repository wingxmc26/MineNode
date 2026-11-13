import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: dir,
  envDir: path.resolve(dir, '..'), // read VITE_* from the repo-root .env
  plugins: [react()],
  build: { outDir: path.resolve(dir, '../dist/client'), emptyOutDir: true, sourcemap: false },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
});
