import type { Browser, Page } from '@playwright/test';
import { expect, test, unlockWhenAsked, keepDeviceCopy } from '../test';
import { addUser, install, newServer, type Server } from './staffMock';

/**
 * The staff console's new sections (update 5): Overview, Academic › Programmes and courses, Content (announcements),
 * People › Student accounts, and area scopes on the Team page, against the stand-in that applies the database's rules
 * (supabase/tests/admin.test.ts proves the same rules on the real SQL). Students see the results.
 */
test.use({ autoProfile: false });

const NOW = new Date('2026-11-03T04:00:00Z');
const STUDENT = { email: 'test+con-student@routine.test', password: 'test only console student' };
const OWNER = { email: 'test+con-owner@routine.test', password: 'test only console owner' };
const CAT_REP = { email: 'test+con-catrep@routine.test', password: 'test only console catrep' };
const CAT_ADMIN = { email: 'test+con-catadmin@routine.test', password: 'test only console catadmin' };
const CONTENT_REP = { email: 'test+con-contentrep@routine.test', password: 'test only console contentrep' };
const CONTENT_ADMIN = { email: 'test+con-contentadmin@routine.test', password: 'test only console contentadmin' };
const HELPER = { email: 'test+con-helper@routine.test', password: 'test only console helper' };

function server(): Server {
  const s = newServer();
  const student = addUser(s, STUDENT.email, STUDENT.password, undefined, false);
  s.profiles.set(student.id, { username: 'teststudent', programme_id: 'cse', intake: '241', setup_complete: true });
  addUser(s, HELPER.email, HELPER.password, undefined, true);
  addUser(s, OWNER.email, OWNER.password, { role: 'super_admin', scopes: [], expiresAt: null });
  addUser(s, CAT_REP.email, CAT_REP.password, { role: 'rep', scopes: [{ kind: 'area', scope: 'catalog' }], expiresAt: null });
  addUser(s, CAT_ADMIN.email, CAT_ADMIN.password, { role: 'admin', scopes: [{ kind: 'area', scope: 'catalog' }], expiresAt: null });
  addUser(s, CONTENT_REP.email, CONTENT_REP.password, { role: 'rep', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: null });
  addUser(s, CONTENT_ADMIN.email, CONTENT_ADMIN.password, { role: 'admin', scopes: [{ kind: 'area', scope: 'content' }], expiresAt: null });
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

async function asStudent(page: Page, s: Server) {
  await signIn(page, s, STUDENT);
  await page.getByLabel('Full name').fill('Test Student');
  await page.getByLabel('Student ID').fill('999000310');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Programme', { exact: true }).selectOption('cse');
  await page.getByLabel('Curriculum', { exact: true }).selectOption('spring-2023-to-spring-2026');
  await page.getByLabel('Which trimester are you in now?').fill('4');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start my term' }).click();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
}

async function staffPage(browser: Browser, s: Server, who: { email: string; password: string }): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' })).newPage();
  // Publishing and live changes ask first; these tests mean them.
  page.on('dialog', (d) => void d.accept());
  await signIn(page, s, who);
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: /^(Continue|Turn on)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  return page;
}

test('programmes and courses: a rep drafts, an admin previews and publishes, students get it on their next open', async ({ page, browser }) => {
  await keepDeviceCopy(page);
  const s = server();
  const rep = await staffPage(browser, s, CAT_REP);
  // A catalog rep has only the sections their area needs.
  await expect(rep.getByRole('tab')).toHaveText(['Overview', 'Academic', 'Email', 'Audit log']);
  await rep.getByRole('tab', { name: 'Academic' }).click();
  await expect(rep.getByText('Students have the copy built into the app')).toBeVisible();
  await rep.getByRole('button', { name: 'Start a draft' }).click();
  await rep.getByLabel('Programme', { exact: true }).selectOption('cse');
  await rep.getByLabel('Batch 2 credits').fill('139');
  await rep.getByRole('button', { name: 'Add a course' }).click();
  const dlg = rep.getByRole('dialog', { name: 'Add a course' });
  await dlg.getByLabel('Code').fill('cse4999');
  await dlg.getByLabel('Title').fill('TEST Elective');
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(rep.getByRole('list', { name: 'Courses' })).toContainText('CSE 4999 TEST Elective');
  // A mistake is named and blocks nothing until publishing.
  await rep.getByLabel('Batch 1 credits').fill('900');
  await expect(rep.getByRole('alert')).toContainText('degree credits must be a number from 1 to 250');
  await rep.getByLabel('Batch 1 credits').fill('141');
  await expect(rep.getByRole('alert')).toHaveCount(0);
  await rep.getByRole('button', { name: 'Save draft' }).click();
  await expect(rep.getByText('Draft saved.')).toBeVisible();
  await expect(rep.getByRole('button', { name: 'Review and publish' })).toHaveCount(0);
  expect(s.catalog).toHaveLength(1);
  expect(s.courseFiles.map((f) => f.programme_id)).toEqual(['cse']);

  const admin = await staffPage(browser, s, CAT_ADMIN);
  await admin.getByRole('tab', { name: 'Academic' }).click();
  await admin.getByRole('list', { name: 'Drafts' }).getByRole('button', { name: 'Open' }).click();
  await admin.getByRole('button', { name: 'Review and publish' }).click();
  const review = admin.getByRole('dialog', { name: 'Publish this catalog?' });
  await expect(review.getByTestId('catalog-changes')).toContainText('Changed: Computer Science and Engineering (batch Spring 2023 to Spring 2026: 138 → 139 credits)');
  await expect(review.getByTestId('catalog-changes')).toContainText('Added: Summer 2026 onwards: CSE 4999 TEST Elective');
  await review.getByRole('button', { name: 'Publish to students' }).click();
  await expect(admin.getByText('Version 1 is published.')).toBeVisible();
  await expect(admin.getByText(/Students have version 1/)).toBeVisible();
  await admin.getByRole('tab', { name: 'Audit log' }).click();
  await expect(admin.getByRole('heading', { name: 'Audit log' }).locator('..')).toContainText('published the catalog (v1)');

  // The student's app fetches it in the background and uses it from the next open.
  await asStudent(page, s);
  await page.goto('/#/profile');
  await expect(page.getByText('138 credits, from the Spring 2023 to Spring 2026 curriculum')).toBeVisible();
  await page.reload();
  await page.goto('/#/profile');
  await expect(page.getByText('139 credits, from the Spring 2023 to Spring 2026 curriculum')).toBeVisible();
});

test('announcements: drafted by a rep, published by an admin, shown to the right students, dismissible', async ({ page, browser }) => {
  await keepDeviceCopy(page);
  const s = server();
  const rep = await staffPage(browser, s, CONTENT_REP);
  await expect(rep.getByRole('tab')).toHaveText(['Overview', 'Content', 'Email', 'Audit log']);
  await rep.getByRole('tab', { name: 'Content' }).click();
  await rep.getByRole('button', { name: 'New announcement' }).click();
  const form = rep.getByRole('dialog', { name: 'New announcement' });
  await form.getByLabel('Title').fill('TEST Mid-term routine');
  await form.getByLabel('Message').fill('The mid-term routine is out: https://www.uiu.ac.bd/notice/test. <b>Good luck</b>');
  await form.getByRole('button', { name: 'BSCSE', exact: true }).click();
  await form.getByLabel('Intakes (optional)').fill('2024');
  await form.getByRole('button', { name: 'Save draft' }).click();
  await expect(form.getByRole('alert')).toContainText('"2024" is not an intake code');
  await form.getByLabel('Intakes (optional)').fill('241, 242');
  await form.getByRole('button', { name: 'Preview' }).click();
  await expect(form.getByRole('article', { name: 'Announcement: TEST Mid-term routine' })).toBeVisible();
  await form.getByRole('button', { name: 'Save draft' }).click();
  await expect(rep.getByText('Draft saved. It isn’t shown to students until it’s published.')).toBeVisible();
  const row = rep.getByRole('listitem').filter({ hasText: 'TEST Mid-term routine' });
  await expect(row).toContainText('Draft · BSCSE · intakes Spring 2024, Summer 2024');
  await expect(row.getByRole('button', { name: 'Publish' })).toHaveCount(0);

  const admin = await staffPage(browser, s, CONTENT_ADMIN);
  await admin.getByRole('tab', { name: 'Content' }).click();
  await admin.getByRole('listitem').filter({ hasText: 'TEST Mid-term routine' }).getByRole('button', { name: 'Publish' }).click();
  await expect(admin.getByText('“TEST Mid-term routine” is published.')).toBeVisible();
  // Another one for EEE students only.
  s.announcements.push({ id: 'an-eee', status: 'published', title: 'TEST EEE lab moved', body: 'Lab 2 is in room 610.', programmes: ['eee'], intakes: null, starts_at: '2026-01-01T00:00:00Z', ends_at: null, created_by: 'x', created_at: NOW.toISOString(), updated_at: NOW.toISOString(), published_at: NOW.toISOString() });

  await asStudent(page, s);
  const card = page.getByRole('article', { name: 'Announcement: TEST Mid-term routine' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: 'https://www.uiu.ac.bd/notice/test' })).toHaveAttribute('href', 'https://www.uiu.ac.bd/notice/test');
  // Markup is shown as text, never as HTML.
  await expect(card).toContainText('<b>Good luck</b>');
  await expect(page.getByText('TEST EEE lab moved')).toHaveCount(0);
  await card.getByRole('button', { name: 'Dismiss "TEST Mid-term routine"' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Announcement: TEST Mid-term routine' })).toHaveCount(0);

  // Taken down: a rep can't, the admin can; it's in the audit log.
  await admin.getByRole('listitem').filter({ hasText: 'TEST Mid-term routine' }).getByRole('button', { name: 'Take down' }).click();
  await expect(admin.getByText('“TEST Mid-term routine” was taken down.')).toBeVisible();
  await admin.getByRole('tab', { name: 'Audit log' }).click();
  await expect(admin.getByRole('heading', { name: 'Audit log' }).locator('..')).toContainText('took down an announcement: “TEST Mid-term routine”');
});

test('the super admin: overview, student accounts (suspend with a reason), and console areas on the Team page', async ({ browser }) => {
  const s = server();
  s.reports.push({ id: 'r1', user_id: 'x', type: 'bug', message: 'TEST report', page: '#/today', context: {}, programme: null, batch: null, screenshot_path: null, status: 'new', created_at: NOW.toISOString(), updated_at: NOW.toISOString(), last_reply_at: null, seen_reply_at: null });
  const owner = await staffPage(browser, s, OWNER);
  await expect(owner.getByRole('tab')).toHaveText(['Overview', 'Academic', 'Inbox', 'Content', 'People', 'Email', 'Site', 'Audit log']);
  const overview = owner.getByTestId('overview');
  await expect(owner.getByText('Needs attention', { exact: true })).toBeVisible();
  await expect(overview).toContainText('1 new report not handled yet');
  await overview.getByRole('listitem').filter({ hasText: 'new report' }).getByRole('button', { name: 'Open' }).click();
  await expect(owner.getByRole('tab', { name: 'Inbox', selected: true })).toBeVisible();

  await owner.getByRole('tab', { name: 'People' }).click();
  await owner.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Student accounts' }).click();
  // Everyone is listed at once; the filters narrow it.
  const list = owner.getByRole('list', { name: 'Accounts' }).getByRole('listitem');
  await expect(owner.getByRole('status').filter({ hasText: /accounts$/ })).toHaveText(`${s.users.size} accounts`);
  await owner.getByLabel('Show').selectOption('staff');
  await owner.getByRole('button', { name: 'Search' }).click();
  await expect(list).toHaveCount(s.staff.size);
  await owner.getByLabel('Show').selectOption('all');
  await owner.getByLabel('Programme').selectOption('cse');
  await owner.getByLabel('Username or email').fill('teststudent');
  await owner.getByRole('button', { name: 'Search' }).click();
  await expect(list).toHaveCount(1);
  await expect(list).toContainText('@teststudent · test+con-student@routine.test');
  await expect(list).toContainText('BSCSE · intake Spring 2024 · set up');
  // The account's details: account information only, and opening it is logged.
  await list.getByRole('button', { name: 'Open test+con-student@routine.test' }).click();
  const person = owner.getByRole('dialog', { name: 'test+con-student@routine.test' });
  await expect(person.getByRole('definition').first()).toHaveText('@teststudent');
  expect(s.audit.filter((a) => a.action === 'person.viewed')).toHaveLength(1);
  await person.getByRole('button', { name: 'Suspend' }).click();
  const dlg = owner.getByRole('dialog', { name: 'Suspend this account?' });
  await dlg.getByRole('button', { name: 'Suspend' }).click();
  await expect(dlg.getByRole('alert')).toHaveText('Give a reason. It goes in the audit log.');
  await dlg.getByLabel('Reason').fill('TEST spam reports');
  await dlg.getByRole('button', { name: 'Suspend' }).click();
  await expect(owner.getByRole('dialog', { name: 'test+con-student@routine.test' }).getByText('Suspended', { exact: true })).toBeVisible();
  expect(s.suspended.size).toBe(1);
  await owner.getByRole('dialog', { name: 'test+con-student@routine.test' }).getByRole('button', { name: 'Close' }).click();
  await expect(list).toContainText('Suspended');
  // Staff accounts aren't suspended or removed from here.
  await owner.getByLabel('Programme').selectOption('');
  await owner.getByLabel('Username or email').fill('test+con-catrep');
  await owner.getByRole('button', { name: 'Search' }).click();
  await expect(list).toContainText('Staff account: change it on the Team page.');
  await list.getByRole('button', { name: 'Open test+con-catrep@routine.test' }).click();
  const staffDlg = owner.getByRole('dialog', { name: 'test+con-catrep@routine.test' });
  await expect(staffDlg.getByRole('button', { name: /Suspend|Remove/ })).toHaveCount(0);
  await staffDlg.getByRole('button', { name: 'Close' }).click();

  await owner.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Team' }).click();
  const form = owner.getByRole('region', { name: 'Appoint an admin or rep' });
  await form.getByLabel('Email').fill(HELPER.email);
  await form.getByRole('button', { name: 'Announcements', exact: true }).click();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(owner.getByText(`${HELPER.email} is now a rep. The change applies right away.`)).toBeVisible();
  const helper = [...s.users.values()].find((u) => u.email === HELPER.email)!;
  expect(s.staff.get(helper.id)?.scopes).toEqual([{ kind: 'area', scope: 'content' }]);

  await owner.getByRole('tab', { name: 'Audit log' }).click();
  await expect(owner.getByRole('heading', { name: 'Audit log' }).locator('..')).toContainText('suspended an account. Reason: TEST spam reports');
});

test('exam routine: a rep pastes it, an admin publishes, the student adds their own exams in one tap', async ({ page, browser }) => {
  const s = server();
  const UG_REP = { email: 'test+con-ugrep@routine.test', password: 'test only console ugrep' };
  const UG_ADMIN = { email: 'test+con-ugadmin@routine.test', password: 'test only console ugadmin' };
  addUser(s, UG_REP.email, UG_REP.password, { role: 'rep', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], expiresAt: null });
  addUser(s, UG_ADMIN.email, UG_ADMIN.password, { role: 'admin', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], expiresAt: null });

  const rep = await staffPage(browser, s, UG_REP);
  await rep.getByRole('tab', { name: 'Academic' }).click();
  await rep.getByRole('navigation', { name: 'Academic' }).getByRole('button', { name: 'Exam routine' }).click();
  const box = rep.getByLabel('Mid-term routine');
  await box.fill('Course, Section, Date, Start, End, Room\nCSE 3421, A, 06/12/2026, 9:00 AM, 11:00 AM, 330\nCSE 3421, B, 07/12/2026, 9:00 AM, 11:00 AM, 401\nMATH 1151, All, 2026-12-08, someday, 11:00');
  await expect(rep.getByRole('alert')).toContainText('Line 4: the times need to look like 9:00 AM or 14:30.');
  await expect(rep.getByRole('button', { name: 'Save' })).toBeDisabled();
  await box.fill('CSE 3421, A, 06/12/2026, 9:00 AM, 11:00 AM, 330\nCSE 3421, B, 07/12/2026, 9:00 AM, 11:00 AM, 401');
  await rep.getByRole('button', { name: 'Save' }).click();
  await expect(rep.getByText('Draft saved.')).toBeVisible();
  await expect(rep.getByRole('button', { name: 'Publish to students' })).toHaveCount(0);

  const admin = await staffPage(browser, s, UG_ADMIN);
  await admin.getByRole('tab', { name: 'Academic' }).click();
  await admin.getByRole('navigation', { name: 'Academic' }).getByRole('button', { name: 'Exam routine' }).click();
  await admin.getByRole('button', { name: 'Publish to students' }).click();
  await expect(admin.getByText('Mid-term routine published. Students can add their exams now.')).toBeVisible();

  // The student, in CSE 3421 section A, sees only their own exam and adds it.
  await asStudent(page, s);
  await page.goto('/#/courses');
  await page.getByRole('button', { name: 'Add course' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Add course' });
  await dlg.getByLabel('Course code').fill('CSE 3421');
  await dlg.getByLabel('Title').fill('Software Engineering');
  await dlg.getByLabel('Section').fill('A');
  await dlg.getByRole('button', { name: 'Sat + Tue' }).click();
  await page.getByRole('button', { name: 'Save course' }).click();
  await page.goto('/#/today');
  const card = page.getByRole('region', { name: 'The exam routine is out' });
  await expect(card).toContainText('CSE 3421 mid-term: Sun, 6 Dec, 9:00 AM–11:00 AM · Room 330');
  await expect(card).not.toContainText('401');
  await card.getByRole('button', { name: 'Add it to my exams' }).click();
  await expect(page.getByText('1 exam added. Reminders follow your settings.')).toBeVisible();
  await expect(card).toHaveCount(0);
  // It's now one of the student's own exams, on the course page.
  await page.goto('/#/courses');
  await page.getByRole('link', { name: /CSE 3421/ }).first().click();
  await expect(page.getByRole('button', { name: /^Edit .*6 Dec/ })).toBeVisible();
});

test('offered sections: a catalog admin imports the list; the planner shows sections and names clashes', async ({ page, browser }) => {
  const s = server();
  const admin = await staffPage(browser, s, CAT_ADMIN);
  await admin.getByRole('tab', { name: 'Academic' }).click();
  await admin.getByRole('navigation', { name: 'Academic' }).getByRole('button', { name: 'Offered sections' }).click();
  await admin.getByRole('textbox', { name: 'Sections' }).fill('ENG 1011, A, English I, Sat Tue 08:30-09:50 @330, TEST Teacher\nENG 1011, B, English I, Sun Wed 11:11-12:30 @401\nBDS 1201, C, History of the Emergence of Bangladesh, Tue Thu 09:00-10:20 @610');
  await expect(admin.getByText('3 sections read.')).toBeVisible();
  await admin.getByRole('button', { name: 'Save for Spring 2027' }).click();
  await expect(admin.getByText('3 sections saved for Spring 2027. Students see them now.')).toBeVisible();
  expect(s.templates.filter((t) => t.trimester_id === 'uiu-271' && t.verified)).toHaveLength(3);

  await asStudent(page, s);
  await page.goto('/#/degree');
  const plan = page.getByRole('region', { name: 'Plan next trimester' });
  const row = (code: string) => plan.getByRole('list', { name: 'Courses for next term' }).getByRole('listitem').filter({ has: page.getByText(code, { exact: true }) });
  await row('ENG 1011').getByRole('checkbox').check();
  await row('BDS 1201').getByRole('checkbox').check();
  const finder = plan.getByRole('group', { name: 'Sections offered in Spring 2027' });
  await finder.getByLabel('ENG 1011').selectOption('A');
  await finder.getByLabel('BDS 1201').selectOption('C');
  await expect(finder.getByRole('alert')).toContainText('ENG 1011 (A) (8:30 AM–9:50 AM) and BDS 1201 (C) (9:00 AM–10:20 AM) are both on Tue at the same time.');
  await finder.getByLabel('ENG 1011').selectOption('B');
  await expect(finder.getByRole('alert')).toHaveCount(0);
  await expect(finder).toContainText('These sections don’t clash.');
});


const PEOPLE_ADMIN = { email: 'test+con-peopleadmin@routine.test', password: 'test only console peopleadmin' };
const VICTIM = { email: 'test+con-victim@routine.test', password: 'test only console victim' };

test('removals: an admin asks, the super admin approves (30 days) or removes now; staff are never removable', async ({ browser }) => {
  const s = server();
  addUser(s, PEOPLE_ADMIN.email, PEOPLE_ADMIN.password, { role: 'admin', scopes: [{ kind: 'area', scope: 'people' }], expiresAt: null });
  const victim = addUser(s, VICTIM.email, VICTIM.password, undefined, false);
  s.profiles.set(victim.id, { username: 'testvictim', programme_id: 'eee', intake: '233', setup_complete: true });

  // The admin can't remove, only ask; a reason is needed.
  const admin = await staffPage(browser, s, PEOPLE_ADMIN);
  await admin.getByRole('tab', { name: 'People' }).click();
  await admin.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Student accounts' }).click();
  await admin.getByRole('button', { name: `Open ${VICTIM.email}` }).click();
  const card = admin.getByRole('dialog', { name: VICTIM.email });
  await expect(card.getByRole('button', { name: 'Remove account' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Ask to remove' }).click();
  const ask = admin.getByRole('dialog', { name: 'Ask to remove this account?' });
  await ask.getByRole('button', { name: 'Ask the super admin' }).click();
  await expect(ask.getByRole('alert')).toHaveText('Give a reason. It goes in the audit log.');
  await ask.getByLabel('Reason').fill('TEST fake sign-up');
  await ask.getByRole('button', { name: 'Ask the super admin' }).click();
  await expect(admin.getByText(`Asked the super admin to remove ${VICTIM.email}.`)).toBeVisible();
  expect(s.suspended.has(victim.id)).toBe(false); // a request alone changes nothing
  await admin.getByRole('dialog', { name: VICTIM.email }).getByRole('button', { name: 'Close' }).click();
  await expect(admin.getByRole('region', { name: 'Your removal requests' })).toContainText('Waiting for the super admin');

  // The super admin sees it on the Overview and approves: signed out, gone in 30 days, can be cancelled.
  const owner = await staffPage(browser, s, OWNER);
  await owner.getByRole('tab', { name: 'People' }).click();
  await owner.getByRole('navigation', { name: 'People' }).getByRole('button', { name: 'Student accounts' }).click();
  const removals = owner.getByRole('region', { name: 'Removals' });
  await expect(removals).toContainText('1 request waits for you.');
  await removals.getByRole('button', { name: `Approve removing ${VICTIM.email}` }).click();
  await owner.getByRole('dialog', { name: 'Approve this removal?' }).getByRole('button', { name: 'Approve' }).click();
  await expect(removals).toContainText('Goes for good on 3 Dec 2026');
  expect(s.suspended.has(victim.id)).toBe(true);
  await removals.getByRole('button', { name: `Open ${VICTIM.email}` }).click();
  const v = owner.getByRole('dialog', { name: VICTIM.email });
  await v.getByRole('button', { name: 'Cancel the removal' }).click();
  const cancel = owner.getByRole('dialog', { name: 'Cancel this removal?' });
  await cancel.getByLabel('Reason').fill('TEST real student after all');
  await cancel.getByRole('button', { name: 'Cancel the removal' }).click();
  await expect(owner.getByText(`${VICTIM.email} keeps the account and can sign in again.`)).toBeVisible();
  expect(s.suspended.has(victim.id)).toBe(false);

  // Removing permanently now needs the email typed exactly; then the account is gone.
  await owner.getByRole('dialog', { name: VICTIM.email }).getByRole('button', { name: 'Remove account' }).click();
  const rm = owner.getByRole('dialog', { name: 'Remove this account?' });
  await rm.getByRole('radio', { name: /Permanently now/ }).check();
  await rm.getByLabel('Reason').fill('TEST spam account');
  await rm.getByLabel(`Type ${VICTIM.email} to confirm`).fill('wrong@routine.test');
  await rm.getByRole('button', { name: 'Remove permanently now' }).click();
  await expect(rm.getByRole('alert')).toHaveText('Type the account’s email exactly to confirm.');
  await rm.getByLabel(`Type ${VICTIM.email} to confirm`).fill(VICTIM.email);
  await rm.getByRole('button', { name: 'Remove permanently now' }).click();
  await expect(owner.getByText(`${VICTIM.email} was removed.`)).toBeVisible();
  expect([...s.users.values()].some((u) => u.id === victim.id)).toBe(false);
  expect(s.audit.filter((a) => a.entity_id === victim.id).map((a) => a.action)).toEqual([
    'person.viewed',
    'person.removal_requested',
    'person.viewed', // the admin's window shows the request (a fresh read, logged like any other)
    'person.removal_approved',
    'person.viewed',
    'person.removal_cancelled',
    'person.viewed',
    'person.removal_now',
    'person.removed',
  ]);
  await owner.getByRole('tab', { name: 'Audit log' }).click();
  await expect(owner.getByRole('heading', { name: 'Audit log' }).locator('..')).toContainText('removed an account permanently');
});

test('team: an admin appoints reps in any area and manages every rep, but never admins', async ({ browser }) => {
  const s = server();
  const admin = await staffPage(browser, s, CONTENT_ADMIN);
  // Without Student accounts, People is just the team.
  await admin.getByRole('tab', { name: 'People' }).click();
  // Every rep is listed, including another admin's; no other admins, and no admin role to give.
  const team = admin.getByRole('region', { name: 'Reps' });
  await expect(team).toContainText(CAT_REP.email);
  await expect(team).not.toContainText(CAT_ADMIN.email);
  const form = admin.getByRole('region', { name: 'Appoint a rep' });
  await expect(form.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);
  // Areas the admin doesn't hold themself are offered too.
  await form.getByLabel('Email').fill(HELPER.email);
  await form.getByRole('button', { name: 'Programmes and courses', exact: true }).click();
  await form.getByRole('button', { name: 'Graduate calendar', exact: true }).click();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByText(`${HELPER.email} is now a rep. The change applies right away.`)).toBeVisible();
  const helper = [...s.users.values()].find((u) => u.email === HELPER.email)!;
  expect(s.staff.get(helper.id)).toMatchObject({ role: 'rep', scopes: [{ kind: 'calendar', scope: 'graduate' }, { kind: 'area', scope: 'catalog' }] });
  // Another admin's rep can be removed too.
  await team.getByRole('listitem').filter({ hasText: CAT_REP.email }).getByRole('button', { name: 'Remove' }).click();
  await expect(admin.getByText(`${CAT_REP.email} is no longer staff.`)).toBeVisible();
});
