import type { Page } from '@playwright/test';
import { expect, test, unlockWhenAsked } from '../test';
import { addUser, install, jwt, newServer, type Server } from './supabaseMock';

/** Regressions from the Phase 2 user-side pass, against the stateful Supabase stand-in (U-01, U-03, U-07, U-09–U-12, U-14). */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const A = { email: 'test+a@routine.test', password: 'test only password a' };
const B = { email: 'test+b@routine.test', password: 'test only password b' };

async function signIn(page: Page, who: { email: string; password: string }) {
  await unlockWhenAsked(page, who.password);
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function setUp(page: Page, name: string) {
  await page.getByRole('heading', { name: /set up your term/ }).waitFor();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Student ID').fill('999000001');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Which trimester are you in now?').fill('2');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 }).waitFor();
}

async function ready(page: Page): Promise<Server> {
  await page.clock.setFixedTime(NOW);
  const s = newServer();
  addUser(s, A.email, A.password);
  addUser(s, B.email, B.password);
  await install(page, s);
  await page.goto('/');
  return s;
}

const ownerOf = (s: Server, email: string) => s.users.get(email)!.id;

test('U-01: a second student on a shared device never receives the first student’s data', async ({ page }) => {
  const s = await ready(page);
  await signIn(page, A);
  await setUp(page, 'Test Student A');
  await expect.poll(() => s.rows.some((r) => r.owner === ownerOf(s, A.email) && r.id === 'profile'), { timeout: 15_000 }).toBe(true);

  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign out, keep data on this device' }).click();
  // Signed out: sign-in is required, and the kept routine is waiting on this device.
  await expect(page.getByRole('heading', { name: 'Your routine is still on this device' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);

  await signIn(page, B);
  const prompt = page.getByRole('dialog', { name: 'This device has another student’s data' });
  await expect(prompt).toBeVisible();
  expect(s.rows.filter((r) => r.owner === ownerOf(s, B.email))).toEqual([]);
  // A choice B has to make: Escape, Back and a stray tap leave it open.
  await page.keyboard.press('Escape');
  await page.goBack();
  await page.mouse.click(4, 4);
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Close' })).toHaveCount(0);

  await prompt.getByRole('button', { name: 'Remove their data and load mine' }).click();
  await expect(page.getByRole('heading', { name: /set up your term/ })).toBeVisible();
  expect(s.rows.some((r) => r.owner === ownerOf(s, B.email) && JSON.stringify(r.data).includes('Test Student A'))).toBe(false);
});

test('U-03: a reset link opened before setup asks for the new password first', async ({ page }) => {
  const s = await ready(page);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(A.email);
  await page.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(page.getByText(/we've sent a link to choose a new password/)).toBeVisible();
  await page.goto('/?code=reset-code#/today');
  const dlg = page.getByRole('dialog', { name: 'Choose a new password' });
  await expect(dlg).toBeVisible();
  await dlg.getByLabel('New password').fill('test only brand new password');
  await dlg.getByRole('button', { name: /Save password/ }).click();
  await expect(page.getByText(/Password saved/)).toBeVisible();
  expect(s.users.get(A.email)!.password).toBe('test only brand new password');
});

test('U-07: setting up while the first sync is slow still uploads the profile', async ({ page }) => {
  const s = await ready(page);
  s.fail = { match: /push_records/, delayMs: 5000, times: 1 };
  await signIn(page, A);
  await setUp(page, 'Test Student A');
  await expect.poll(() => s.rows.some((r) => r.owner === ownerOf(s, A.email) && r.id === 'profile'), { timeout: 15_000 }).toBe(true);
});

test('U-10 and U-12: sign-in errors stay by the form; sync errors are plain', async ({ page }) => {
  const s = await ready(page);
  await signIn(page, { email: A.email, password: 'wrong password!!' });
  await expect(page.getByRole('alert').filter({ hasText: 'Wrong email or password.' })).toBeVisible();
  await page.waitForTimeout(6000); // longer than a toast lasts
  await expect(page.getByRole('alert').filter({ hasText: 'Wrong email or password.' })).toBeVisible();

  await signIn(page, A);
  await setUp(page, 'Test Student A');
  s.fail = { match: /push_records|records/, status: 500 };
  await page.goto('/#/settings');
  await page.getByRole('button', { name: /Sync now/ }).click();
  await expect(page.getByText('Sync failed. It will retry automatically.').first()).toBeVisible();
  await expect(page.getByText(/injected failure/)).toHaveCount(0);
});

test('U-11: an expired sign-in says so, asks to sign in again, and keeps the routine', async ({ page }) => {
  const s = await ready(page);
  await signIn(page, A);
  await setUp(page, 'Test Student A');
  const uid = ownerOf(s, A.email);
  await page.evaluate((tok) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('sb-') && x.endsWith('-auth-token'))!;
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), access_token: tok, expires_at: 1, refresh_token: 'dead' }));
  }, jwt(uid, 1));
  await page.reload();
  await expect(page.getByText(/Your sign-in ran out/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your routine is still on this device' })).toBeVisible();
  await signIn(page, A);
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), Test/, level: 1 })).toBeVisible();
});

test('U-09: offline before the forms are saved, opening one explains why', async ({ page, context }) => {
  await ready(page);
  await signIn(page, A);
  await setUp(page, 'Test Student A');
  // Block the forms chunk as if the connection dropped before it was fetched.
  await context.route('**/assets/forms-*.js', (r) => r.abort('internetdisconnected'));
  await page.reload();
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: 'Add task' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Can’t open this offline yet' })).toBeVisible();
});

test('an expired or already-used reset link says so', async ({ page }) => {
  await ready(page);
  await page.goto('/?code=already-used#/today');
  await expect(page.getByRole('alert').filter({ hasText: 'That link has expired or was already used.' })).toBeVisible();
});
