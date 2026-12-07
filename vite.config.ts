/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the app from /aozora-reader/
const base = process.env.VITE_BASE ?? '/aozora-reader/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Aozora Reader',
        short_name: '青空Reader',
        description: 'Read Aozora Bunko works with furigana and tap-to-lookup.',
        lang: 'ja',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#faf8f3',
        theme_color: '#faf8f3',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. Tokenizer dictionary (kuromoji/) and JMdict data (dict/) are large
        // and are downloaded on demand: the app stores them itself (Cache Storage / IndexedDB).
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        globIgnores: ['kuromoji/**', 'dict/**'],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // No runtimeCaching for kuromoji/: the tokeniser worker keeps those files in its own
        // Cache Storage ('aozora-tokenizer-v1'), so a SW copy would just double the storage.
      },
    }),
  ],
  worker: { format: 'es' },
  // Tokeniser worker (src/lib/tokenize.worker.ts) imports these CommonJS kuromoji internals. The
  // dev dep scanner doesn't follow `new Worker(new URL(...))`, so list them here; otherwise they
  // are discovered at runtime and the dev server reloads the page during the first import.
  optimizeDeps: {
    include: ['@sglkc/kuromoji/src/Tokenizer.js', '@sglkc/kuromoji/src/dict/DynamicDictionaries.js', 'fflate'],
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    testTimeout: 60000,
  },
});
