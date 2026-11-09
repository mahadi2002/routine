import type { Browser, Page } from '@playwright/test';
import { expect, test } from '../test';
import { addProfile, addUser, install, newServer, session, type Server } from './supabaseMock';

/**
 * Update 2: the student's planner data leaves the device sealed with a data key only they can unlock (their password,
 * or the recovery code shown once). The stand-in server stores whatever it's sent, so these checks show what a real
 * server would hold. TEST DATA ONLY.
 */
test.use({ autoProfile: false, autoRecoveryCode: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const EMAIL = 'tenc263001@bscse.uiu.ac.bd';
const PASSWORD = 'test only encryption river';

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

test('the server only holds sealed data; the password unlocks it on a new device, the recovery code without one', async ({ browser }) => {
  const s = newServer();
  const u = addUser(s, EMAIL, PASSWORD);
  addProfile(s, u, { username: 'tenc', programme_id: 'cse', intake: '263', setup_complete: true });

  // First device (the account finished setup on the server): the new data key's recovery code comes first, once.
  const phone = await freshPage(browser, s);
  await signIn(phone);
  const heading = phone.getByRole('heading', { name: 'Save your recovery code', level: 1 });
  await expect(heading).toBeVisible();
  const code = (await phone.getByTestId('recovery-code').textContent())!.trim();
  expect(code).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
  // B-02: kept for the reload below, but sealed: nothing in the device's storage shows the code itself.
  const kept = await phone.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k) ?? '').join('\n'));
  expect(kept).not.toContain(code);
  expect(kept).not.toContain(code.replace(/-/g, ''));
  // It stays until the student says it's saved, also across a reload.
  await expect(phone.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await phone.reload();
  await expect(phone.getByTestId('recovery-code')).toHaveText(code);
  await phone.getByRole('checkbox', { name: /saved my recovery code/ }).check();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await expect(heading).toHaveCount(0);
  // Then this device's own details.
  await phone.getByLabel('Full name').fill('TEST Encrypted Student');
  await phone.getByLabel('Student ID').fill('999000600');
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Which trimester are you in now?').fill('1');
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByRole('button', { name: 'Start my term' }).click();
  await expect(phone.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();

  // The server holds the wrapped key and sealed bodies only: no name, no student ID.
  await expect.poll(() => s.rows.some((r) => r.owner === u.id && r.id === 'profile'), { timeout: 30_000 }).toBe(true);
  const mine = s.rows.filter((r) => r.owner === u.id && !r.deleted);
  expect(mine.every((r) => (r.data as { e?: number }).e === 1)).toBe(true);
  expect(JSON.stringify(mine)).not.toMatch(/Encrypted Student|999000600/);
  expect(s.dataKeys.get(u.id)?.by_password).toBeTruthy();
  expect(JSON.stringify(s.dataKeys.get(u.id))).not.toContain(PASSWORD);

  // Second device, password sign-in: unlocked without asking, and the routine is there.
  const laptop = await freshPage(browser, s);
  await signIn(laptop);
  await expect(laptop.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  await expect(laptop.getByRole('heading', { name: 'Unlock your data' })).toHaveCount(0);

  // Unlocked once per device: coming back doesn't ask again.
  await laptop.reload();
  await expect(laptop.getByRole('heading', { name: 'Unlock your data' })).toHaveCount(0);
  await expect(laptop.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  // Nothing readable is kept in the browser's storage: the old database is gone and the vault is sealed.
  const stored = await laptop.evaluate(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name);
    return { names, local: JSON.stringify(localStorage) };
  });
  expect(stored.names).not.toContain('routine');
  expect(stored.local).not.toMatch(/Encrypted Student|999000600/);

  // Third device, signed in without a password (an email link): the recovery code unlocks it; a wrong one doesn't.
  const lab = await freshPage(browser, s);
  s.passwordProof = false; // This session didn't come from a password sign-in.
  await lab.addInitScript((ses) => localStorage.setItem('sb-127-auth-token', JSON.stringify(ses)), session(s, u));
  await lab.goto('/');
  await expect(lab.getByRole('heading', { name: 'Unlock your data' })).toBeVisible();
  // Lost both? A link to the account's email is offered.
  await lab.getByRole('button', { name: 'Email me a recovery link' }).click();
  await expect(lab.getByText('Check your email and open the link on this device.')).toBeVisible();
  await lab.getByLabel('Password or recovery code').fill('AAAAA-BBBBB-CCCCC-DDDDD-EEEEE');
  await lab.getByRole('button', { name: 'Unlock' }).click();
  await expect(lab.getByText('That password or recovery code doesn’t unlock your data.')).toBeVisible();
  await lab.getByLabel('Password or recovery code').fill(code.toLowerCase().replace(/-/g, ' '));
  await lab.getByRole('button', { name: 'Unlock' }).click();
  await expect(lab.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();

  // It stays open on this device until the student signs out, and signing out removes the kept key.
  await lab.reload();
  await expect(lab.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  const keptKeys = () =>
    lab.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const r = indexedDB.open('routine-device-keys', 1);
          r.onerror = () => reject(r.error);
          r.onsuccess = () => {
            const c = r.result.transaction('keys').objectStore('keys').count();
            c.onerror = () => reject(c.error);
            c.onsuccess = () => {
              r.result.close();
              resolve(c.result);
            };
          };
        }),
    );
  expect(await keptKeys()).toBe(1);
  await lab.goto('/#/settings');
  await lab.getByRole('button', { name: 'Sign out', exact: true }).click();
  await lab.getByRole('button', { name: 'Sign out, keep data on this device' }).click();
  await expect.poll(keptKeys).toBe(0);

  // A session from a link in the account's email opens the data with no password or code.
  s.emailProof = true;
  const home = await freshPage(browser, s);
  await home.addInitScript((ses) => localStorage.setItem('sb-127-auth-token', JSON.stringify(ses)), session(s, u));
  await home.goto('/');
  await expect(home.getByRole('heading', { name: /^Good (morning|afternoon|evening), TEST/, level: 1 })).toBeVisible();
  await expect(home.getByRole('heading', { name: 'Unlock your data' })).toHaveCount(0);
});

test('the account password still opens the data when its locked copy of the key is gone', async ({ browser }) => {
  const s = newServer();
  const u = addUser(s, EMAIL, PASSWORD);
  addProfile(s, u, { username: 'tenc', programme_id: 'cse', intake: '263', setup_complete: true });
  const phone = await freshPage(browser, s);
  await signIn(phone);
  await phone.getByRole('checkbox', { name: /saved my recovery code/ }).check();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Full name').fill('TEST Encrypted Student');
  await phone.getByLabel('Student ID').fill('999000600');
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByLabel('Which trimester are you in now?').fill('1');
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByRole('button', { name: 'Start my term' }).click();
  await expect(phone.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await expect.poll(() => s.escrow.size).toBe(1);

  // As after an old password reset: the password no longer has a locked copy of the key.
  const keys = s.dataKeys.get(u.id)!;
  keys.by_password = null;

  const laptop = await freshPage(browser, s);
  await signIn(laptop);
  // What this proves is the unlock; the first device's details may not have synced yet, so the greeting isn't the signal.
  await expect.poll(() => s.dataKeys.get(u.id)!.by_password, { timeout: 20_000 }).not.toBeNull();
  await expect(laptop.getByRole('heading', { name: 'Unlock your data' })).toHaveCount(0);

  // Sitting open, the app doesn't keep syncing: its own bookkeeping isn't an edit.
  await laptop.waitForTimeout(4000);
  let pulls = 0;
  laptop.on('request', (r) => {
    if (r.url().includes('/rest/v1/records')) pulls++;
  });
  await laptop.waitForTimeout(7000);
  expect(pulls).toBeLessThanOrEqual(1);
});
