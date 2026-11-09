import type { Page } from '@playwright/test';
import { expect, saveRecoveryCodeWhenAsked, test, unlockWhenAsked, keepDeviceCopy } from '../test';
import { addUser, install, newServer, type Server } from './staffMock';

/**
 * Feedback and bug reports, student and staff side, against the stand-in that applies the database's rules
 * (supabase/tests/feedback.test.ts proves the same rules on the real SQL).
 */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const STUDENT = { email: 'test+fb-student@routine.test', password: 'test only feedback student' };
const OTHER = { email: 'test+fb-other@routine.test', password: 'test only feedback other' };
const ADMIN = { email: 'test+fb-admin@routine.test', password: 'test only feedback admin' };
const REP = { email: 'test+fb-rep@routine.test', password: 'test only feedback rep' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAK0lEQVR4nO3NMQ0AAAgDsElDGtKQhgw4mvRvqudExGKxWCwWi8VisVj8N15Z9Ahqw6k4mAAAAABJRU5ErkJggg==', 'base64');
const XSS = '<img src=x onerror=alert(1)> The Today page shows the wrong room for CSE 1111.';

function server(): Server {
  const s = newServer();
  addUser(s, STUDENT.email, STUDENT.password, undefined, false);
  addUser(s, OTHER.email, OTHER.password, undefined, false);
  addUser(s, ADMIN.email, ADMIN.password, { role: 'admin', scopes: [{ kind: 'calendar', scope: 'graduate' }], expiresAt: null });
  addUser(s, REP.email, REP.password, { role: 'rep', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], expiresAt: null });
  return s;
}

async function signIn(page: Page, s: Server, who: { email: string; password: string }) {
  await unlockWhenAsked(page, who.password);
  await page.clock.setFixedTime(NOW);
  await install(page, s);
  await page.goto('/');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function asStudent(page: Page, s: Server, who = STUDENT) {
  await signIn(page, s, who);
  await page.getByLabel('Full name').fill('Test Student');
  await page.getByLabel('Student ID').fill('999000300');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Curriculum', { exact: true }).selectOption('spring-2023-to-spring-2026');
  await page.getByLabel('Which trimester are you in now?').fill('4');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
}

async function asStaff(page: Page, s: Server, who: { email: string; password: string }) {
  await signIn(page, s, who);
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: /^(Continue|Turn on)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
}

test('a student reports a bug with a screenshot; an admin replies and resolves it; the student sees it', async ({ page, browser }) => {
  await keepDeviceCopy(page);
  const s = server();
  let alerts = 0;
  page.on('dialog', (d) => {
    if (d.type() === 'alert') alerts++;
    void d.dismiss();
  });
  await asStudent(page, s);

  // The button is on every page, and the details are shown before sending.
  await page.goto('/#/courses');
  await page.getByRole('button', { name: 'Feedback' }).click();
  const dlg = page.getByRole('dialog', { name: 'Send feedback' });
  const details = dlg.getByRole('group').or(dlg.locator('details'));
  await expect(dlg.locator('details')).toHaveAttribute('open', '');
  await expect(details.getByText('#/courses')).toBeVisible();
  await expect(dlg.getByText('App version')).toBeVisible();
  await expect(dlg.getByText('spring-2023-to-spring-2026')).toBeVisible();

  // Too short, and a file that isn't an image, are refused.
  await dlg.getByLabel('What went wrong?').fill('Broken');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(dlg.getByRole('alert')).toHaveText('Tell us a little more: at least 10 characters.');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
  await expect(dlg.getByRole('alert')).toHaveText('Choose a PNG, JPEG or WebP image.');

  await dlg.getByLabel('What went wrong?').fill(XSS);
  await dlg.locator('input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  await expect(dlg.getByRole('img', { name: 'Your screenshot' })).toBeVisible();
  await page.getByRole('button', { name: 'Send', exact: true }).dblclick();
  await expect(page.getByText('Thanks. Replies will show in My reports.')).toBeVisible();
  expect(s.reports).toHaveLength(1);
  const sent = s.reports[0]!;
  expect(sent).toMatchObject({ type: 'bug', page: '#/courses', programme: 'cse', batch: 'spring-2023-to-spring-2026', status: 'new' });
  expect(sent.screenshot_path).toMatch(new RegExp(`^${sent.user_id}/${sent.id}\\.(webp|jpg)$`));
  expect(Object.keys(sent.context)).toEqual(['App version', 'Browser', 'System', 'Screen', 'Connection', 'Language']);

  // An admin finds it with the filters, sees the screenshot, replies and changes the status.
  const adminPage = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  adminPage.on('dialog', (d) => {
    if (d.type() === 'alert') alerts++;
    void d.dismiss();
  });
  await asStaff(adminPage, s, ADMIN);
  await adminPage.getByRole('tab', { name: 'Inbox' }).click();
  const panel = adminPage.getByRole('tabpanel', { name: 'Inbox' });
  await panel.getByLabel('Type').selectOption('feedback');
  await expect(panel.getByText('No reports match.')).toBeVisible();
  await panel.getByLabel('Type').selectOption('bug');
  await panel.getByLabel('Status').selectOption('new');
  await panel.getByLabel('Programme').selectOption('cse');
  await panel.getByLabel('Batch').selectOption('spring-2023-to-spring-2026');
  await panel.getByRole('button', { name: /The Today page shows the wrong room/ }).click();
  await expect(panel.getByText(XSS).first()).toBeVisible();
  await expect(panel.getByRole('img', { name: 'Screenshot from the student' })).toBeVisible();
  await panel.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'In progress' }).click();
  await expect(adminPage.getByText('Marked in progress')).toBeVisible();
  await panel.getByLabel('Reply to the student').fill('Thanks! <b>Fixed</b> in the next update.');
  await panel.getByRole('button', { name: 'Send reply' }).click();
  await expect(adminPage.getByText('Reply sent. The student sees it in My reports.')).toBeVisible();
  expect(s.audit.filter((a) => a.entity === 'feedback_report').map((a) => a.action)).toEqual(['feedback.status', 'feedback.reply']);

  // The student is told on the next open: a dot, a one-time note, and "New reply" until they open it.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Feedback' })).toBeVisible();
  await expect(page.getByText('The রুটিন team replied to your report.')).toBeVisible();
  await page.goto('/#/reports');
  const row = page.getByRole('button', { name: /The Today page shows the wrong room/ });
  await expect(row).toContainText('In progress');
  await expect(row).toContainText('New reply');
  await row.click();
  await expect(page.getByText('Thanks! <b>Fixed</b> in the next update.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Screenshot you sent' })).toBeVisible();
  await expect.poll(() => s.reports[0]!.seen_reply_at).not.toBeNull();
  await page.reload();
  await expect(page.getByRole('button', { name: /The Today page shows the wrong room/ })).not.toContainText('New reply');
  expect(alerts).toBe(0);
});

test('reports stay private: another student sees none, a rep has no Reports tab, signed-out visitors are asked to sign in', async ({ page, browser }) => {
  const s = server();
  await asStudent(page, s);
  await page.getByRole('button', { name: 'Feedback' }).click();
  await page.getByRole('dialog', { name: 'Send feedback' }).getByLabel('What went wrong?').fill('Private report from the first student.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thanks. Replies will show in My reports.')).toBeVisible();

  const other = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  await saveRecoveryCodeWhenAsked(other);
  await asStudent(other, s, OTHER);
  await other.goto('/#/reports');
  await expect(other.getByText('Nothing sent yet.')).toBeVisible();

  const rep = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  await asStaff(rep, s, REP);
  await expect(rep.getByRole('tab', { name: 'Inbox' })).toHaveCount(0);

  const visitor = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  await visitor.clock.setFixedTime(NOW);
  await install(visitor, s);
  // Signed-out visitors can't reach reports (or anything else) without signing in.
  await visitor.goto('/#/reports');
  await expect(visitor.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(visitor.getByRole('button', { name: 'Feedback' })).toHaveCount(0);
});

test('the rate limit is explained', async ({ page }) => {
  const s = server();
  await asStudent(page, s);
  for (let i = 1; i <= 6; i++) {
    await page.getByRole('button', { name: 'Feedback' }).click();
    await page.getByRole('dialog', { name: 'Send feedback' }).getByLabel('What went wrong?').fill(`Report number ${i} from a busy student.`);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    if (i < 6) await expect(page.getByText('Thanks. Replies will show in My reports.').first()).toBeVisible();
  }
  await expect(page.getByRole('dialog', { name: 'Send feedback' }).getByRole('alert')).toHaveText('You have sent 5 reports in the last hour. Please wait a while before sending another.');
  expect(s.reports).toHaveLength(5);
});

test('the feedback form, My reports and the Reports tab pass axe and fit a phone', async ({ page, browser }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const s = server();
  await page.setViewportSize({ width: 390, height: 844 });
  await asStudent(page, s);
  const check = async (p: Page, where: string) => {
    const r = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${where}: ${v.id}`)).toEqual([]);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${where} overflow`).toBe(0);
  };
  await page.getByRole('button', { name: 'Feedback' }).click();
  await page.getByRole('dialog', { name: 'Send feedback' }).getByLabel('What went wrong?').fill('A long enough report for the layout check.');
  await check(page, 'form');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thanks. Replies will show in My reports.')).toBeVisible();
  await page.goto('/#/reports');
  await page.getByRole('button', { name: /A long enough report/ }).click();
  await check(page, 'my reports');
  const admin = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 } })).newPage();
  await asStaff(admin, s, ADMIN);
  await admin.getByRole('tab', { name: 'Inbox' }).click();
  await admin.getByRole('button', { name: /A long enough report/ }).click();
  await check(admin, 'reports tab');
});

test('the workflow: assign, internal notes the student never sees, resolve, and the student reopens with a message', async ({ page, browser }) => {
  const s = server();
  await asStudent(page, s);
  await page.getByRole('button', { name: 'Feedback' }).click();
  await page.getByRole('dialog', { name: 'Send feedback' }).getByLabel('What went wrong?').fill('TEST The exam date on Today is a day early.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thanks. Replies will show in My reports.')).toBeVisible();

  const admin = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  await asStaff(admin, s, ADMIN);
  await admin.getByRole('tab', { name: 'Inbox' }).click();
  const panel = admin.getByRole('tabpanel', { name: 'Inbox' });
  await panel.getByRole('button', { name: /The exam date on Today/ }).click();
  await panel.getByLabel('Assigned to').selectOption({ label: `Me (${ADMIN.email})` });
  await expect(admin.getByText(`Assigned to ${ADMIN.email}.`)).toBeVisible();
  await panel.getByLabel('Add a note for the team').fill('TEST Same as the Sunday off-by-one bug.');
  await panel.getByRole('button', { name: 'Add note' }).click();
  await expect(panel.getByRole('region', { name: 'Internal notes' })).toContainText('TEST Same as the Sunday off-by-one bug.');
  await panel.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Resolved' }).click();
  await expect(admin.getByText('Marked resolved')).toBeVisible();

  // The student never sees the note; they reopen it with a message.
  await page.goto('/#/reports');
  await page.getByRole('button', { name: /The exam date on Today/ }).click();
  await expect(page.getByText('Same as the Sunday off-by-one bug')).toHaveCount(0);
  await page.getByLabel('Still a problem? Tell the team').fill('TEST Still a day early after the update.');
  await page.getByRole('button', { name: 'Reopen and send' }).click();
  await expect(page.getByText('Reopened. The team will take another look.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Replies' })).toContainText('You ·');
  expect(s.reports[0]).toMatchObject({ status: 'in_progress', reopened_count: 1 });

  // The admin sees it waiting, in their own list, with the student's message marked as theirs.
  await admin.reload();
  await admin.getByRole('tab', { name: 'Inbox' }).click();
  await panel.getByLabel('Assigned', { exact: true }).selectOption('me');
  const row = panel.getByRole('button', { name: /The exam date on Today/ });
  await expect(row).toContainText('New message');
  await expect(row).toContainText('reopened');
  await row.click();
  await expect(panel.getByRole('region', { name: 'Conversation' })).toContainText('Student ·');
  // The report being worked on stays in view whatever the filter; closed, the filter applies.
  await row.click();
  await panel.getByLabel('Assigned', { exact: true }).selectOption('none');
  await expect(panel.getByText('No reports match.')).toBeVisible();
  expect(s.audit.filter((a) => a.entity === 'feedback_report').map((a) => a.action)).toEqual(['feedback.assigned', 'feedback.note', 'feedback.status', 'feedback.reopened']);
});
