import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
/** A second build with placeholder Supabase settings; the staff tests mock its API with page.route. */
const STAFF_PORT = 4174;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // Four browsers at once on one machine can take longer than the default 5 s to draw a page; a real failure still
  // fails, just a few seconds later. (Staff tests timed out at random under load, and passed alone.)
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    trace: 'retain-on-failure',
    timezoneId: 'Asia/Dhaka',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'staff/**',
      use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PORT}` },
    },
    // Safari's engine on an iPhone profile. WebKit can't be downloaded in every environment, so it
    // runs only when PW_WEBKIT is set (CI). Real iOS behaviour such as storage eviction needs a device.
    ...(process.env.PW_WEBKIT
      ? [
          {
            name: 'iphone',
            testMatch: ['smoke.spec.ts', 'offline.spec.ts', 'import-slip.spec.ts', 'ios.spec.ts', 'downloads.spec.ts', 'calendar-update.spec.ts', 'headers.spec.ts', 'account.spec.ts'],
            use: { ...devices['iPhone 15'], baseURL: `http://localhost:${PORT}` },
          },
        ]
      : []),
    {
      name: 'staff',
      testMatch: 'staff/**/*.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${STAFF_PORT}`, serviceWorkers: 'block' },
    },
  ],
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      port: PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      command: `npx vite build --outDir dist-staff && npx vite preview --outDir dist-staff --port ${STAFF_PORT} --strictPort`,
      port: STAFF_PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      // Fewer key-stretching rounds in this test build only (the site uses 600,000): keys are made and opened often here.
      env: { ROUTINE_PLAIN_BUILD: '1', VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_e2e', VITE_KDF_ITERATIONS: '2000', VITE_VAPID_PUBLIC_KEY: 'BP7hUAvKuMYfgXsEqUQp85MD23x_bnD2ecGD9cSvDi87p_OYr2yMyLMEzv40rG0P8G5hjFpkXhe-EctNg9Y4n8Y' },
    },
  ],
});
