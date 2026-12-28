import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**', '**/node_modules/**'],
    },
  },
  build: {
    outDir: 'dist',
  },
});
