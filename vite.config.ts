import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { getWorkerAssetsDir } from '@cloudflare/build-output-utils';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { cloudflareHeaders, webAnalytics } from './build/headers';

// Builds for Cloudflare (`.cloudflare/output`, served by `vite preview` in workerd) unless a plain
// `dist`-style build is asked for: unit tests, and the staff e2e build with its own --outDir.
const forCloudflare = !process.env.VITEST && !process.env.ROUTINE_PLAIN_BUILD;

export default defineConfig(({ mode }) => ({
  plugins: [
    forCloudflare && cloudflare(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      // The service worker must sit next to index.html in the deployed assets.
      outDir: forCloudflare ? getWorkerAssetsDir(process.cwd()) : undefined,
      includeAssets: ['favicon.svg', 'logo-light.svg', 'logo-dark.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'রুটিন — Routine',
        short_name: 'রুটিন',
        description: 'Trimester planner for university students. Works offline.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#fbfbfb',
        theme_color: '#fbfbfb',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2,json}'],
        navigateFallback: '/index.html',
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Phone notifications: shows a pushed reminder and opens the app at it (public/push-sw.js).
        importScripts: ['push-sw.js'],
      },
    }),
    webAnalytics(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL),
    cloudflareHeaders(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Libraries change less often than app code: separate chunks stay cached across app updates.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'dexie', test: /node_modules[\\/]dexie(-react-hooks)?[\\/]/ },
            { name: 'rrule', test: /node_modules[\\/]rrule[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'build/**/*.test.ts', 'supabase/tests/**/*.test.ts'],
    environment: 'node',
  },
}));
