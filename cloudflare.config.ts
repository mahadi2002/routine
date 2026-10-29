import { defineConfig } from 'cf/config';

// Deployed as a Worker that only serves static assets (no server code). Security and cache
// headers come from the `_headers` file that `build/headers.ts` writes into the build output.
export default defineConfig({
  worker: {
    name: 'routine',
    compatibilityDate: '2026-10-29',
    observability: { enabled: true },
    assets: { notFoundHandling: 'single-page-application' },
  },
});
