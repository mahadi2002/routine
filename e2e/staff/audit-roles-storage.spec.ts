import type { Browser, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, unlockWhenAsked } from '../test';
import { addUser, install, newServer, type Server } from './staffMock';

/**
 * AUDIT (pre-release, 4 Nov 2026), TEST accounts in the Supabase stand-in only. Records, for each staff role, the
 * console sections and buttons it gets; and what a student's sign-in leaves in browser storage at each step (after
 * the recovery code, while unlocked, after signing out). Results go to e2e-screenshots/audit for the report.
 */
test.use({ autoProfile: false });
const OUT = 'e2e-screenshots/audit';
const NOW = new Date('2026-11-03T04:00:00Z');
const pw = (n: string) => `test only audit ${n} password`;

type Staff = Parameters<typeof addUser>[3];
const ROLES: [string, Staff][] = [
  ['super-admin', { role: 'super_admin', scopes: [], expiresAt: null }],
  ['cal-admin-ug', { role: 'admin', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], expiresAt: null }],
  ['cal-admin-grad', { role: 'admin', scopes: [{ kind: 'calendar', scope: 'graduate' }], expiresAt: null }],
  ['cal-admin-pharm', { role: 'admin', scopes: [{ kind: 'calendar', scope: 'pharmacy' }], expiresAt: null }],
  ['cal-rep-ug', { role: 'rep', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], expiresAt: null }],
  ['cal-rep-grad', { role: 'rep', scopes: [{ kind: 'calendar', scope: 'graduate' }], expiresAt: null }],
  ['cal-rep-pharm', { role: 'rep', scopes: [{ kind: 'calendar', scope: 'pharmacy' }], expiresAt: null }],
  ['catalog-admin', { role: 'admin', scopes: [{ kind: 'area', scope: 'catalog' }], expiresAt: null }],
  ['catalog-rep', { role: 'rep', scopes: [{ kind: 'area', scope: 'catalog' }], expiresAt: null }],
  ['content-admin', { role: 'admin', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: null }],
  ['content-rep', { role: 'rep', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: null }],
  ['people-admin', { role: 'admin', scopes: [{ kind: 'area', scope: 'people' }], expiresAt: null }],
  ['subject-cse', { role: 'rep', scopes: [{ kind: 'subject', scope: 'CSE' }], expiresAt: null }],
  ['expired-admin', { role: 'admin', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: '2026-10-01T00:00:00Z' }],
];

function server(): Server {
  const s = newServer();
  for (const [name, staff] of ROLES) addUser(s, `test+audit-${name}@routine.test`, pw(name), staff);
  addUser(s, 'test+audit-nofactor@routine.test', pw('nofactor'), { role: 'admin', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: null }, false);
  addUser(s, 'test+audit-student@routine.test', pw('student'), undefined, false);
  return s;
}

async function open(browser: Browser, s: Server, name: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  page.on('dialog', (d) => void d.dismiss());
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel(/UIU email or username|^Email$/).first().fill(`test+audit-${name}@routine.test`);
  await page.getByLabel('Password', { exact: true }).fill(pw(name));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  return page;
}

test('AUDIT roles: what each staff role can open', async ({ browser }) => {
  test.setTimeout(600_000);
  const s = server();
  const out: Record<string, unknown> = {};
  for (const [name] of [...ROLES, ['nofactor', undefined] as [string, Staff]]) {
    const page = await open(browser, s, name);
    const code = page.getByLabel('6-digit code');
    await Promise.race([code.waitFor({ timeout: 20_000 }), page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 20_000 })]).catch(() => {});
    if (await code.isVisible()) {
      await code.fill('123456');
      await page.getByRole('button', { name: /^(Continue|Turn on)$/ }).click();
    }
    await page.waitForTimeout(1500);
    const tabs = await page.getByRole('tab').allInnerTexts();
    const rec: Record<string, unknown> = { h1: await page.getByRole('heading', { level: 1 }).first().innerText().catch(() => null), tabs };
    for (const t of tabs) {
      await page.getByRole('tab', { name: t }).click();
      await page.waitForTimeout(500);
      const sub = await page.getByRole('navigation').filter({ hasNotText: 'Main' }).getByRole('button').allInnerTexts().catch(() => []);
      rec[t] = { sub, buttons: [...new Set(await page.locator('main button').allInnerTexts())].filter(Boolean).slice(0, 40) };
    }
    out[name] = rec;
    await page.close();
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/roles.json`, JSON.stringify(out, null, 2));
});

/** Everything in browser storage that isn't the theme or a dismissed note. */
const snapshot = (page: Page) =>
  page.evaluate(async () => {
    const ls = Object.fromEntries(Object.keys(localStorage).map((k) => [k, (localStorage.getItem(k) ?? '').slice(0, 160)]));
    const ss = Object.fromEntries(Object.keys(sessionStorage).map((k) => [k, (sessionStorage.getItem(k) ?? '').slice(0, 160)]));
    const dbs = (await indexedDB.databases()).map((d) => d.name);
    const caches_ = 'caches' in self ? await caches.keys() : [];
    return { localStorage: ls, sessionStorage: ss, indexedDB: dbs, caches: caches_, cookies: document.cookie };
  });

test('AUDIT storage: what a student leaves on the device at each step', async ({ page }) => {
  test.setTimeout(240_000);
  const s = server();
  const steps: Record<string, unknown> = {};
  await unlockWhenAsked(page, pw('student'));
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel(/UIU email or username/).fill('test+audit-student@routine.test');
  await page.getByLabel('Password', { exact: true }).fill(pw('student'));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Full name').fill('TEST Audit Student');
  await page.getByLabel('Student ID').fill('011201234');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Which trimester are you in now?').fill('2');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  // The recovery code screen: before it's acknowledged.
  const codeHeading = page.getByRole('heading', { name: 'Save your recovery code', level: 1 });
  await codeHeading.waitFor({ timeout: 60_000 }).catch(() => {});
  const shown = (await page.getByTestId('recovery-code').textContent().catch(() => null))?.trim() ?? null;
  steps.atRecoveryCode = await snapshot(page);
  if (await codeHeading.isVisible()) {
    await page.getByRole('checkbox', { name: /saved my recovery code/ }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible({ timeout: 60_000 });
  steps.unlocked = await snapshot(page);
  await page.reload();
  await page.waitForTimeout(3000);
  steps.afterReloadBeforeUnlock = await snapshot(page);
  // Does the recovery code shown on screen still sit anywhere in storage?
  const codeKept = shown ? JSON.stringify(steps).includes(shown.replace(/\s/g, '').slice(0, 12)) : null;
  await page.goto('/#/settings');
  const signOut = page.getByRole('button', { name: 'Sign out' });
  if (await signOut.isVisible().catch(() => false)) {
    await signOut.click();
    const keep = page.getByRole('button', { name: /keep|Sign out/i }).last();
    if (await keep.isVisible().catch(() => false)) await keep.click();
  }
  await page.waitForTimeout(2000);
  steps.afterSignOut = await snapshot(page);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/storage.json`, JSON.stringify({ recoveryCodeShown: !!shown, recoveryCodeFoundInStorageAfterShown: codeKept, steps }, null, 2));
});
