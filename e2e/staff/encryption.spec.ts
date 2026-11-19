import type { Browser, Page } from '@playwright/test';
import { expect, test } from '../test';
import { addProfile, addUser, install, newServer, type Server } from './supabaseMock';

/** Student data lives on the server, tied to the account. TEST DATA ONLY. */
test.use({ autoProfile: false, autoRecoveryCode: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const EMAIL = 'tenc263001@bscse.uiu.ac.bd';
const PASSWORD = 'test only river stone';

async function freshPage(browser: Browser, s: Server): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  return page;
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function setUp(page: Page) {
  await page.getByLabel('Full name').fill('TEST Student');
  await page.getByLabel('Student ID').fill('999000600');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Which trimester are you in now?').fill('1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
}

function account() {
  const s = newServer();
  const u = addUser(s, EMAIL, PASSWORD);
  addProfile(s, u, { username: 'tenc', programme_id: 'cse', intake: '263', setup_complete: true });
  return { s, u };
}

test('no unlock or recovery code; data is saved plain with the account and returns on another device', async ({ browser }) => {
  const { s } = account();
  const phone = await freshPage(browser, s);
  await signIn(phone);
  await expect(phone.getByRole('heading', { name: 'Save your recovery code' })).toHaveCount(0);
  await setUp(phone);
  await expect.poll(() => s.rows.some((r) => JSON.stringify(r.data).includes('TEST Student')), { timeout: 15_000 }).toBe(true);
  expect(s.dataKeys.size).toBe(0);

  const laptop = await freshPage(browser, s);
  await signIn(laptop);
  await expect(laptop.getByRole('heading', { name: 'Unlock your data' })).toHaveCount(0);
  await expect(laptop.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible({ timeout: 20_000 });
});

test('signing out removes the data from this device; it comes back after signing in', async ({ browser }) => {
  const { s } = account();
  const page = await freshPage(browser, s);
  await signIn(page);
  await setUp(page);
  await expect.poll(() => s.rows.length, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  const kept = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(kept).not.toContain('routine');
  await signIn(page);
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible({ timeout: 20_000 });
});

test('a refresh shows the routine from this tab, and signing out clears that copy', async ({ browser }) => {
  const { s } = account();
  const page = await freshPage(browser, s);
  await signIn(page);
  await setUp(page);
  await expect(page.locator('#boot')).toHaveCount(0);
  const copy = () => page.evaluate(() => sessionStorage.getItem('routine-tab-copy'));
  await expect.poll(copy).toContain('TEST Student');
  // Nothing may be needed from the server for the page to come back.
  await page.route('**/rest/v1/records*', (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.unroute('**/rest/v1/records*');
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.getByRole('dialog', { name: 'Sign out' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeVisible();
  expect(await copy()).toBeNull();
});

test('a device with unsaved offline edits stays signed in until they are saved', async ({ browser }) => {
  const { s } = account();
  const page = await freshPage(browser, s);
  await signIn(page);
  await setUp(page);
  await expect.poll(() => s.rows.length).toBeGreaterThan(0);
  await page.evaluate(() => (location.hash = '#/tasks'));
  await page.getByRole('button', { name: 'Add task' }).first().click();
  await page.getByRole('dialog').getByLabel('Task').fill('TEST offline edit');
  await page.context().setOffline(true);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('TEST offline edit').first()).toBeVisible();
  await page.evaluate(() => localStorage.setItem('routine-last-active', String(Date.now() - 25 * 60 * 60_000)));
  await page.clock.setFixedTime(new Date(NOW.getTime() + 5 * 60_000));
  await page.mouse.click(5, 5);
  await page.waitForTimeout(1500);
  await expect(page.getByText('TEST offline edit').first()).toBeVisible();
  expect(JSON.stringify(s.rows)).not.toContain('TEST offline edit');

  // The tap above counts as use, so the device stays signed in; back online the edit reaches the server.
  await page.context().setOffline(false);
  await expect.poll(() => JSON.stringify(s.rows), { timeout: 20_000 }).toContain('TEST offline edit');
});

test('a device unused for more than a day is signed out', async ({ browser }) => {
  const { s } = account();
  const page = await freshPage(browser, s);
  await signIn(page);
  await setUp(page);
  await page.evaluate(() => localStorage.setItem('routine-last-active', String(Date.now() - 25 * 60 * 60_000)));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeVisible({ timeout: 20_000 });
});

test('signing in again after being signed out for being away stays signed in', async ({ browser }) => {
  const { s } = account();
  const page = await freshPage(browser, s);
  await signIn(page);
  await setUp(page);
  await expect.poll(() => JSON.stringify(s.rows), { timeout: 15_000 }).toContain('TEST Student');
  await page.evaluate(() => localStorage.setItem('routine-last-active', String(Date.now() - 3 * 24 * 60 * 60_000)));
  await page.reload();
  await expect(page.getByText('Your sign-in ran out').first()).toBeVisible({ timeout: 20_000 });

  // The days away no longer count once signed out: signing in again opens the routine and it stays open.
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible({ timeout: 20_000 });
});
