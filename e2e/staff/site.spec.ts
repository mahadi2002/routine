import type { Browser, Page } from '@playwright/test';
import { expect, test, throughKeyScreens, unlockWhenAsked } from '../test';
import { addUser, install, newServer, type Server } from './staffMock';

/**
 * Admin features releases 2 and 3, against the stand-in that applies the database's rules (supabase/tests/admin-site.test.ts
 * proves them on the real SQL): the Site tab (notice, maintenance, feature switches, sign-ups, reserved names), account
 * actions (sign out everywhere, password reset, release a username), two-step reset, usage, audit log tools and data
 * requests. TEST DATA ONLY.
 */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const STUDENT = { email: 'test+site-student@routine.test', password: 'test only site student' };
const OWNER = { email: 'test+site-owner@routine.test', password: 'test only site owner' };
const PEOPLE_ADMIN = { email: 'test+site-people@routine.test', password: 'test only site people' };
const REP = { email: 'test+site-rep@routine.test', password: 'test only site rep' };

function server(): Server {
  const s = newServer();
  const student = addUser(s, STUDENT.email, STUDENT.password, undefined, false);
  s.profiles.set(student.id, { username: 'sitestudent', programme_id: 'cse', intake: '241', setup_complete: true });
  addUser(s, OWNER.email, OWNER.password, { role: 'super_admin', scopes: [], expiresAt: null });
  addUser(s, PEOPLE_ADMIN.email, PEOPLE_ADMIN.password, { role: 'admin', scopes: [{ kind: 'area', scope: 'people' }], expiresAt: null });
  addUser(s, REP.email, REP.password, { role: 'rep', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: null });
  return s;
}

async function fresh(browser: Browser, s: Server): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  // Turning maintenance on and sending a reset email ask first; these tests mean them.
  page.on('dialog', (d) => void d.accept());
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  return page;
}

async function staffPage(browser: Browser, s: Server, who: { email: string; password: string }): Promise<Page> {
  const page = await fresh(browser, s);
  await page.goto('/');
  await page.getByLabel(/UIU email or username|^Email$/).first().fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: /^(Continue|Turn on)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  return page;
}

async function studentPage(browser: Browser, s: Server): Promise<Page> {
  const page = await fresh(browser, s);
  await unlockWhenAsked(page, STUDENT.password);
  await page.goto('/');
  await page.getByLabel(/UIU email or username|^Email$/).first().fill(STUDENT.email);
  await page.getByLabel('Password', { exact: true }).fill(STUDENT.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // A page in a new browser context has none of the test fixture's handlers: save the new recovery code here.
  await throughKeyScreens(page);
  await page.getByLabel('Full name').fill('Test Student');
  await page.getByLabel('Student ID').fill('999000320');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Curriculum', { exact: true }).selectOption('spring-2023-to-spring-2026');
  await page.getByLabel('Which trimester are you in now?').fill('4');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  return page;
}

test('the Site tab: a notice everyone sees, maintenance pausing sync, and a feature switch', async ({ browser }) => {
  const s = server();
  const owner = await staffPage(browser, s, OWNER);
  await owner.getByRole('tab', { name: 'Site' }).click();
  const notice = owner.getByRole('region', { name: 'Notice for everyone' });
  await notice.getByLabel('Notice').fill('TEST Maintenance tonight from 1 to 2 AM.');
  await notice.getByRole('button', { name: 'Save notice' }).click();
  await expect(owner.getByText('The notice is saved. Everyone sees it within 10 minutes.')).toBeVisible();
  // The console itself shows it at once.
  await expect(owner.getByRole('note', { name: 'Notice from রুটিন' })).toHaveText('TEST Maintenance tonight from 1 to 2 AM.');

  // A visitor who isn't signed in sees it on the introduction page.
  const visitor = await fresh(browser, s);
  await visitor.goto('/');
  await expect(visitor.getByRole('note', { name: 'Notice from রুটিন' })).toHaveText('TEST Maintenance tonight from 1 to 2 AM.');

  // Report screenshots switched off: the feedback form has no screenshot step.
  await owner.getByRole('switch', { name: 'Screenshots in reports' }).click();
  await expect(owner.getByRole('switch', { name: 'Screenshots in reports' })).toHaveAttribute('aria-checked', 'false');
  // Maintenance on: students see why, and nothing syncs.
  await owner.getByRole('region', { name: 'Maintenance mode' }).getByLabel('Message to students (optional)').fill('TEST Back by 2 AM.');
  await owner.getByRole('button', { name: 'Turn maintenance on' }).click();
  await expect(owner.getByRole('region', { name: 'Maintenance mode' }).getByRole('status')).toHaveText('Maintenance is ON. Syncing is paused for everyone.');

  const student = await studentPage(browser, s);
  await expect(student.getByText('রুটিন is under maintenance.')).toBeVisible();
  await expect(student.getByText(/TEST Back by 2 AM\./)).toBeVisible();
  await expect(student.getByText('Syncing is paused for maintenance.').first()).toBeVisible();
  await student.getByRole('button', { name: 'Feedback' }).click();
  await expect(student.getByRole('dialog').getByText('Add a screenshot')).toHaveCount(0);

  await owner.getByRole('button', { name: 'Turn maintenance off' }).click();
  await expect(owner.getByRole('region', { name: 'Maintenance mode' }).getByRole('status')).toHaveText('Maintenance is off.');
  expect(s.audit.map((a) => a.action).filter((a) => a.startsWith('site.'))).toEqual(['site.notice', 'site.features', 'site.maintenance', 'site.maintenance']);
});

test('sign-ups and reserved names: pause, allow, block; reserve a name', async ({ browser }) => {
  const s = server();
  const owner = await staffPage(browser, s, OWNER);
  await owner.getByRole('tab', { name: 'Site' }).click();
  const signups = owner.getByRole('region', { name: 'Sign-ups' });
  await signups.getByRole('button', { name: 'Pause new sign-ups' }).click();
  await expect(signups.getByRole('status')).toHaveText('New sign-ups are PAUSED.');
  expect(s.site.signups).toEqual({ paused: true });
  await signups.getByLabel('Email address').fill('spammer@example.com');
  await signups.getByRole('button', { name: 'Block' }).click();
  await expect(signups.getByRole('alert')).toHaveText('Give a reason for blocking it (it goes in the audit log).');
  await signups.getByLabel('Reason').fill('TEST spam');
  await signups.getByRole('button', { name: 'Block' }).click();
  await expect(signups.getByRole('list', { name: 'Allowed and blocked addresses' })).toContainText('spammer@example.com · Blocked · TEST spam');
  await signups.getByRole('button', { name: 'Unblock spammer@example.com' }).click();
  await expect(signups.getByRole('list', { name: 'Allowed and blocked addresses' })).toHaveCount(0);

  const names = owner.getByRole('region', { name: 'Reserved usernames' });
  await names.getByLabel('Username', { exact: true }).fill('sitestudent');
  await names.getByLabel('Reason').fill('TEST impersonation');
  await names.getByRole('button', { name: 'Reserve' }).click();
  await expect(names.getByRole('alert')).toHaveText('Someone uses that name now. Release it from their account first.');
  await names.getByLabel('Username', { exact: true }).fill('dean');
  await names.getByRole('button', { name: 'Reserve' }).click();
  await expect(owner.getByText('“dean” is reserved.')).toBeVisible();
  expect(s.reserved.has('dean')).toBe(true);
});

test('account actions: sign out everywhere, a password reset email, release a username; two-step reset for staff', async ({ browser }) => {
  const s = server();
  const student = [...s.users.values()].find((u) => u.email === STUDENT.email)!;
  const admin = await staffPage(browser, s, PEOPLE_ADMIN);
  await admin.getByRole('tab', { name: 'People' }).click();
  await admin.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Student accounts' }).click();
  await admin.getByRole('button', { name: `Open ${STUDENT.email}` }).click();
  const card = admin.getByRole('dialog', { name: STUDENT.email });
  await card.getByRole('button', { name: 'Sign out everywhere' }).click();
  const so = admin.getByRole('dialog', { name: 'Sign out everywhere?' });
  await so.getByLabel('Reason').fill('TEST lost phone');
  await so.getByRole('button', { name: 'Sign out everywhere' }).click();
  await expect(admin.getByText(`${STUDENT.email} was signed out on every device.`)).toBeVisible();
  expect(s.signedOut).toEqual([student.id]);

  await admin.getByRole('dialog', { name: STUDENT.email }).getByRole('button', { name: 'Send a password reset email' }).click();
  await expect(admin.getByText(`Password reset email sent to ${STUDENT.email}.`)).toBeVisible();
  expect(s.resetEmails).toEqual([STUDENT.email]);

  // An admin can release a username but not reserve it.
  await admin.getByRole('dialog', { name: STUDENT.email }).getByRole('button', { name: 'Release @sitestudent' }).click();
  const rel = admin.getByRole('dialog', { name: 'Release @sitestudent?' });
  await expect(rel.getByRole('checkbox')).toHaveCount(0);
  await rel.getByLabel('Reason').fill('TEST impersonation');
  await rel.getByRole('button', { name: 'Release' }).click();
  await expect(admin.getByText('@sitestudent was released. They’ll choose a new username.')).toBeVisible();
  expect(s.profiles.get(student.id)?.username).toBeNull();

  // The super admin resets a rep's two-step sign-in from the Team page.
  const owner = await staffPage(browser, s, OWNER);
  await owner.getByRole('tab', { name: 'People' }).click();
  await owner.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Team' }).click();
  await owner.getByRole('button', { name: `Reset two-step sign-in for ${REP.email}` }).click();
  const reset = owner.getByRole('dialog', { name: 'Reset two-step sign-in?' });
  await reset.getByLabel('Reason').fill('TEST lost authenticator');
  await reset.getByRole('button', { name: 'Reset two-step sign-in' }).click();
  await expect(owner.getByText(`${REP.email} sets up two-step sign-in again at their next sign-in.`)).toBeVisible();
  expect(s.twoStepReset).toHaveLength(1);
});

test('usage counts, audit log filters and a logged CSV export, data requests with due dates', async ({ browser }) => {
  const s = server();
  const owner = await staffPage(browser, s, OWNER);
  // Usage on the Overview: counts only.
  await expect(owner.getByRole('region', { name: 'Usage' }).getByTestId('usage')).toContainText('BSCSE 1');

  // A data request, due 30 days after it came in.
  await owner.getByRole('tab', { name: 'People' }).click();
  await owner.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Data requests' }).click();
  const data = owner.getByRole('region', { name: 'Data requests' });
  await data.getByRole('button', { name: 'Add a request' }).click();
  const form = data.getByRole('form', { name: 'New request' });
  await form.getByLabel('From (email)').fill(STUDENT.email);
  await form.getByLabel('They asked for').selectOption('delete');
  await expect(form).toContainText('Open their account in Student accounts and remove it');
  await form.getByLabel('Received on').fill('2026-11-01');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(data.getByRole('list', { name: 'Data requests' })).toContainText('Deletion · test+site-student@routine.test');
  await expect(data.getByRole('list', { name: 'Data requests' })).toContainText('Due 1 Dec 2026');
  await data.getByRole('button', { name: `Edit the request from ${STUDENT.email}` }).click();
  await data.getByRole('form', { name: 'Edit request' }).getByLabel('Status').selectOption('declined');
  await data.getByRole('form', { name: 'Edit request' }).getByRole('button', { name: 'Save' }).click();
  await expect(data.getByRole('alert')).toHaveText('Note why it was declined.');

  // The audit log, filtered to data requests, exported (and the export is logged).
  await owner.getByRole('tab', { name: 'Audit log' }).click();
  const log = owner.getByRole('region', { name: 'Audit log' });
  await log.getByLabel('What').selectOption({ label: 'Data requests' });
  await log.getByRole('button', { name: 'Show' }).click();
  await expect(log.getByRole('list', { name: 'Audit entries' }).getByRole('listitem')).toHaveCount(1);
  await expect(log.getByRole('list', { name: 'Audit entries' })).toContainText('added a data request');
  const download = owner.waitForEvent('download');
  await log.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^routine-audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(s.audit.at(-1)).toMatchObject({ action: 'audit.exported', details: { rows: 1 } });
});
