/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pages serves the app from /<repository>/; local builds use the root.
  base: process.env.VITE_BASE_PATH ?? '/',
  plugins: [react(), tailwindcss()],
  build: {
    // MapLibre alone is ~1.1 MB minified (~300 KB gzipped); it is split into its
    // own long-cacheable chunk, so the default 500 kB warning doesn't apply.
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Keep the map library in its own long-cacheable chunk.
        manualChunks: (id) => (id.includes('maplibre-gl') ? 'maplibre' : undefined),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
