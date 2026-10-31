import type { Page } from '@playwright/test';
import { expect, test } from '../test';
import { audit } from '../audit';

/** This build has a (fake) Supabase project, so accounts are on. The server is mocked. */
async function mockServer(page: Page) {
  const otp: unknown[] = [];
  await page.route('**/rest/v1/**', (r) => r.fulfill({ json: [] }));
  await page.route('**/auth/v1/otp**', async (r) => {
    otp.push(r.request().postDataJSON());
    await r.fulfill({ json: {} });
  });
  return otp;
}

test('new visitors see sign-in first; the link is emailed', async ({ page }) => {
  const otp = await mockServer(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  // Google sign-in stays hidden until the provider is set up.
  await expect(page.getByRole('button', { name: /Continue with Google/ })).toHaveCount(0);

  // Email + password is the default; the email link is the fallback.
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Email me a sign-in link instead' }).click();
  await page.getByLabel('Email').fill('student@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText(/Check student@example.com for a sign-in link/)).toBeVisible();
  expect(otp).toMatchObject([{ email: 'student@example.com' }]);
});

test('"Continue without an account" opens the app and is remembered on this device', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue without an account' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
  // Signing in later is still in Settings.
  await page.goto('/#/settings');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('the privacy page is readable before signing in', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
});

test('the welcome screen fits from 320px to 1440px', async ({ page }) => {
  await mockServer(page);
  const problems: string[] = [];
  for (const [w, h] of [
    [320, 640],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    problems.push(...(await page.evaluate(audit)).map((p) => `${w}: ${p.kind} ${p.detail}`));
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
