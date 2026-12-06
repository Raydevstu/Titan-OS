import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  // SQLite WASM ships as native ESM with a side-car .wasm asset; the
  // driver supplies locateFile from the ?url asset so pre-bundling is
  // disabled for it (007 persistence layer, browser driver).
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Keep heavy third-party libs in their own chunks so the main bundle
        // stays small and the build doesn't balloon memory usage (prod OOM fix).
        manualChunks: {
          monaco: ['monaco-editor'],
          echarts: ['echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers'],
          sqlite: ['@sqlite.org/sqlite-wasm'],
          vendor: ['react', 'react-dom', 'zustand', 'lucide-react'],
        },
      },
    },
  },
});
