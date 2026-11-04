import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from '../test';
import { addUser, install, newServer, type Server } from './staffMock';

/** Regressions from the Phase 4 admin-side pass (A-01 to A-07), against the rule-enforcing staff mock. */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');
type Acct = { id: string; email: string; password: string; role: 'super_admin' | 'admin' | 'rep' | null; scopes: { kind: 'calendar' | 'subject'; scope: string }[]; mfa: boolean; expired?: boolean };
const STAFF: Acct[] = JSON.parse(readFileSync('e2e/fixtures/test-staff-accounts.json', 'utf8')).accounts;
const acct = (id: string) => STAFF.find((a) => a.id === id)!;

function seed(s: Server) {
  const ids: Record<string, string> = {};
  for (const a of STAFF) ids[a.id] = addUser(s, a.email, a.password, a.role ? { role: a.role, scopes: a.scopes, expiresAt: a.expired ? '2026-11-01T00:00:00Z' : null } : undefined, a.mfa).id;
  for (const [id, uid] of Object.entries(ids)) if (id !== 'owner' && s.staff.get(uid)) s.staff.get(uid)!.appointedBy = ids.owner!;
  return ids;
}

function draftBy(s: Server, uid: string, note: string) {
  const ug = s.versions.find((v) => v.id === 'v-ug')!;
  const d = { ...ug, id: `d-${note.replace(/\W+/g, '-')}`, status: 'draft' as const, version: null, based_on: ug.version, note, created_by: uid, created_at: '2026-11-02T00:00:00Z', published_at: null };
  s.versions.push(d);
  return d;
}

async function signIn(page: Page, s: Server, id: string) {
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel('Email').fill(acct(id).email);
  await page.getByLabel('Password', { exact: true }).fill(acct(id).password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: /^(Continue|Turn on)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  // The console opens on Overview; these checks are about calendars.
  await page.getByRole('tab', { name: 'Academic' }).click();
}

test('A-01: a rep sees someone else’s draft read-only; a refused delete is never reported as done', async ({ page }) => {
  const s = newServer();
  const ids = seed(s);
  draftBy(s, ids['admin-ug']!, 'Admin draft');
  const own = draftBy(s, ids['rep-ug']!, 'Rep draft');
  await signIn(page, s, 'rep-ug');
  await page.getByRole('button', { name: /Admin draft/ }).click();
  await expect(page.getByText('Another staff member’s draft. Only they or an admin of this calendar can change it.')).toBeVisible();
  for (const b of ['Save draft', 'Submit for approval', 'Delete draft', 'Holiday']) await expect(page.getByRole('button', { name: b, exact: true })).toHaveCount(0);

  // Their own draft is editable; if the database refuses the delete (access changed), the app says so.
  await page.getByRole('button', { name: /Rep draft/ }).click();
  await expect(page.getByRole('button', { name: 'Delete draft' })).toBeVisible();
  s.staff.get(ids['rep-ug']!)!.scopes = [{ kind: 'calendar', scope: 'graduate' }];
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'You can’t delete this draft.' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Draft deleted' })).toHaveCount(0);
  expect(s.versions).toContain(own);
});

test('A-02: unsaved draft edits ask before switching away, and before a reload', async ({ page }) => {
  const s = newServer();
  const ids = seed(s);
  draftBy(s, ids['rep-ug']!, 'Rep draft');
  await signIn(page, s, 'rep-ug');
  await page.getByRole('button', { name: /Rep draft/ }).click();
  await page.getByLabel('Change note (shown in the version list)').fill('Rep draft, edited');
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.type());
    // Stay on the draft when asked about switching; leave when the reload warns.
    void (d.type() === 'beforeunload' ? d.accept() : d.dismiss());
  });
  await page.getByRole('button', { name: /^Version \d/ }).click();
  expect(asked).toEqual(['confirm']);
  await expect(page.getByLabel('Change note (shown in the version list)')).toHaveValue('Rep draft, edited');
  await page.reload();
  expect(asked).toEqual(['confirm', 'beforeunload']);
});

test('A-03 and A-06: a failed save is explained in plain words; titles are limited', async ({ page }) => {
  const s = newServer();
  const ids = seed(s);
  draftBy(s, ids['rep-ug']!, 'Rep draft');
  await signIn(page, s, 'rep-ug');
  await page.getByRole('button', { name: /Rep draft/ }).click();
  await page.getByRole('button', { name: 'Holiday', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Add holiday' }).getByLabel('Title')).toHaveAttribute('maxlength', '120');
  await page.keyboard.press('Escape');
  await page.getByLabel('Change note (shown in the version list)').fill('Rep draft, edited');
  s.fail = { match: /PATCH \/rest\/v1\/calendar_versions/, status: 500, times: 1 };
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Something went wrong on the server. Nothing was lost on this screen; try again.' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^server error$/ })).toHaveCount(0);
  await expect(page.getByLabel('Change note (shown in the version list)')).toHaveValue('Rep draft, edited');
});

test('A-04 and A-07: Team refuses an end date in the past and saves once on a double click', async ({ page }) => {
  const s = newServer();
  seed(s);
  addUser(s, 'test+helper@routine.test', 'test only helper river', undefined, false);
  await signIn(page, s, 'owner');
  await page.getByRole('tab', { name: 'People' }).click();
  const form = page.getByRole('region', { name: 'Appoint an admin or rep' });
  await form.getByLabel('Email').fill('test+helper@routine.test');
  await form.getByRole('button', { name: 'Graduate calendar', exact: true }).click();
  await form.getByLabel('Access ends (optional)').fill('2026-01-01');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText(/That end date has passed/)).toBeVisible();
  await form.getByLabel('Access ends (optional)').fill('');
  await form.getByRole('button', { name: 'Save' }).dblclick();
  await expect(page.getByText('test+helper@routine.test is now a rep. The change applies right away.').first()).toBeVisible();
  expect(s.audit.filter((a) => a.action === 'staff.set')).toHaveLength(1);
});

test('A-05: the version list picks up another staff member’s draft when the tab comes back', async ({ page }) => {
  const s = newServer();
  const ids = seed(s);
  await signIn(page, s, 'admin-ug');
  await expect(page.getByRole('button', { name: /Submitted by the rep/ })).toHaveCount(0);
  draftBy(s, ids['rep-ug']!, 'Submitted by the rep');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: /Submitted by the rep/ })).toBeVisible();
});

test('B-01: staff whose end date passed are told so, not set up as a student (no data key, no planner)', async ({ page }) => {
  const s = newServer();
  seed(s);
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel(/UIU email or username|^Email$/).first().fill(acct('rep-expired').email);
  await page.getByLabel('Password', { exact: true }).fill(acct('rep-expired').password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your staff access has ended', level: 1 })).toBeVisible();
  await expect(page.getByText(/It ended on 1 November 2026/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Save your recovery code' })).toHaveCount(0);
  await expect(page.getByLabel('Full name')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', level: 2 })).toBeVisible();
});
