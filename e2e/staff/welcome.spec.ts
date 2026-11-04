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

test('required login: no way past sign-in except the public pages, and no "Continue without an account"', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Continue without an account' })).toHaveCount(0);
  // Every app page sends a signed-out visitor to sign-in.
  for (const r of ['today', 'week', 'courses', 'tasks', 'settings', 'reports', 'admin', 'calculator']) {
    await page.goto(`/#/${r}`);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  }
  // The public pages open on their own, with the way back.
  for (const [r, title] of [['privacy', 'Privacy'], ['terms', 'Terms of use']] as const) {
    await page.goto(`/#/${r}`);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to sign in' })).toBeVisible();
  }
});

test('a device keeping a sealed routine says so on the sign-in screen', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  // A student signed out and kept their (encrypted) routine on this device.
  await page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('routine-vault', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('vault');
        open.onsuccess = () => {
          const tx = open.result.transaction('vault', 'readwrite');
          tx.objectStore('vault').put({ sealed: { e: 1, iv: 'aXY=', ct: 'Y3Q=' }, savedAt: '2026-11-03T04:00:00Z' }, 'some-user');
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
        open.onerror = () => fail(open.error);
      }),
  );
  await page.reload();
  const note = page.getByRole('region', { name: 'Your routine is still on this device' });
  await expect(note).toContainText('It’s encrypted. Sign in, then unlock it');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a visitor learns what রুটিন is before signing up, with sign-in right there', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your whole trimester, ruled out for you.', level: 1 })).toBeVisible();
  for (const name of ['What it does', 'How it works', 'Why you need it', 'Your routine stays yours', 'Questions']) await expect(page.getByRole('heading', { name, level: 2 })).toBeAttached();
  await expect(page.getByRole('region', { name: 'What it does' }).getByRole('listitem')).toHaveCount(6);
  // Sign-in is the default; "Create your account" switches the panel and puts the cursor in it.
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Create your account' }).first().click();
  await expect(page.getByRole('heading', { name: 'Create your account', level: 2 })).toBeVisible();
  await expect(page.getByLabel('UIU email')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Create account', exact: true })).toBeVisible();
  // The FAQ answers the questions a visitor has, without signing in.
  await page.getByText('Is রুটিন made by UIU?').click();
  await expect(page.getByText('It’s an unofficial student project')).toBeVisible();
  await page.getByRole('button', { name: 'I already have one' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', level: 2 })).toBeVisible();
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
