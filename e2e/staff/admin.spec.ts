import type { Page, Route } from '@playwright/test';
import { completeProfileWhenAsked, expect, saveRecoveryCodeWhenAsked, test, unlockWithSavedCodeWhenAsked, keepDeviceCopy } from '../test';
import { readFileSync } from 'node:fs';
import { audit } from '../audit';

/**
 * Staff UI against a stateful mock of the Supabase REST and auth APIs.
 * The server-side rules (roles, areas, RLS, workflow, version numbers, audit, 2FA) are tested on the
 * real SQL in supabase/tests/calendar.test.ts; this covers the screens: two-step sign-in, draft →
 * edit rules → preview → submit → approve → students get the new version, and the team.
 */
const API = 'http://127.0.0.1:54321';
const NOW = new Date('2026-11-03T04:00:00Z');

interface Row {
  id: string;
  trimester_id: string;
  status: string;
  version: number | null;
  based_on: number | null;
  content: { classesStart: string; classesEnd: string; rules: { id: string }[]; events: unknown[] };
  note: string | null;
  review_note: string | null;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  published_at: string | null;
}

type Role = 'super_admin' | 'admin' | 'rep';
interface Staff {
  role: Role;
  scopes: { kind: string; scope: string }[];
  mfa_ok: boolean;
}

function fakeJwt(aal: 'aal1' | 'aal2'): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'staff-1', role: 'authenticated', exp: 4102444800, aal, app_metadata: {} })}.sig`;
}

const user = (email: string) => ({
  id: 'staff-1',
  aud: 'authenticated',
  role: 'authenticated',
  email,
  app_metadata: {},
  user_metadata: { has_password: true },
  factors: [],
  created_at: NOW.toISOString(),
});

/** Signs in (the session is in localStorage) as a staff member, with or without a second factor. */
async function signInAs(page: Page, email: string, aal: 'aal1' | 'aal2' = 'aal2') {
  const session = { access_token: fakeJwt(aal), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: user(email) };
  await page.addInitScript((s) => localStorage.setItem('sb-127-auth-token', JSON.stringify(s)), session);
}

const OWNER: Staff = { role: 'super_admin', scopes: [], mfa_ok: true };
const UG_REP: Staff = { role: 'rep', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], mfa_ok: true };

/** The bundled calendar is the latest published version; the server mock starts from it. */
const B: number = JSON.parse(readFileSync('data/calendars/uiu-263.json', 'utf8')).version.version;

/** `shared` lets a second browser (a student) see the same server as the staff member. */
function mockSupabase(page: Page, staff: Staff | null = OWNER, shared?: Row[]) {
  const v1 = JSON.parse(readFileSync('data/calendars/uiu-263.json', 'utf8')).version;
  const rows: Row[] = shared ?? [
    {
      id: 'v1',
      trimester_id: 'uiu-263',
      status: 'published',
      version: B,
      based_on: null,
      content: { classesStart: v1.classesStart, classesEnd: v1.classesEnd, rules: v1.rules, events: v1.events },
      note: 'Initial calendar from the official PDF',
      review_note: null,
      pdf_path: null,
      created_at: '2026-10-26T00:00:00Z',
      updated_at: '2026-10-26T00:00:00Z',
      submitted_at: null,
      reviewed_at: null,
      published_at: '2026-10-26T00:00:00Z',
    },
  ];
  const audit: object[] = [];
  const team = [
    { user_id: 'staff-1', email: 'owner@example.com', role: 'super_admin', scopes: [], expires_at: null, created_at: NOW.toISOString(), is_you: true },
    { user_id: 'rep-1', email: 'rep@example.com', role: 'rep', scopes: [{ kind: 'calendar', scope: 'undergraduate' }], expires_at: null, created_at: NOW.toISOString(), is_you: false },
  ];
  const appointed: object[] = [];
  const templates = [
    { id: 't1', trimester_id: 'uiu-263', course_code: 'CSE 3421', section: 'A', kind: 'theory', title: 'Software Engineering', teacher: 'Dr. X', sessions: [{ days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }], verified: false, report_count: 2, author_name: null, updated_at: NOW.toISOString() },
    // Matches the CSE prefix but is another subject; a CSE rep must not see it.
    { id: 't2', trimester_id: 'uiu-263', course_code: 'CSEB 101', section: 'A', kind: 'theory', title: 'Other subject', teacher: null, sessions: [], verified: false, report_count: 0, author_name: null, updated_at: NOW.toISOString() },
  ];
  const templateEdits: object[] = [];
  let dataKey: unknown = null;
  const reply = (route: Route, body: unknown, single: boolean) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(single && Array.isArray(body) ? body[0] : body) });

  void page.route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const path = url.pathname;
    if (path.endsWith('/rest/v1/calendar_versions')) {
      if (req.method() === 'GET') {
        let list = [...rows];
        if (url.searchParams.get('status') === 'eq.published') list = list.filter((r) => r.status === 'published').sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
        else list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        const limit = Number(url.searchParams.get('limit') ?? 0);
        return reply(route, limit ? list.slice(0, limit) : list, single);
      }
      if (req.method() === 'POST') {
        const b = req.postDataJSON();
        const row: Row = { ...rows[0]!, ...b, id: `d${rows.length}`, status: 'draft', version: null, created_at: new Date(Date.now() + rows.length * 1000).toISOString(), published_at: null, pdf_path: null, review_note: null };
        rows.push(row);
        audit.push({ id: audit.length + 1, at: NOW.toISOString(), actor: 'admin-1', action: 'draft.created', entity: 'calendar_version', entity_id: row.id, details: {} });
        return reply(route, [row], single);
      }
      if (req.method() === 'PATCH') {
        const id = url.searchParams.get('id')!.replace('eq.', '');
        const row = rows.find((r) => r.id === id)!;
        const b = req.postDataJSON();
        Object.assign(row, b);
        if (b.status === 'published') {
          row.version = Math.max(...rows.filter((r) => r.status === 'published' && r !== row).map((r) => r.version ?? 0)) + 1;
          row.published_at = NOW.toISOString();
        }
        if (b.status) audit.push({ id: audit.length + 1, at: NOW.toISOString(), actor: 'admin-1', action: `status.${b.status}`, entity: 'calendar_version', entity_id: id, details: { version: row.version } });
        return reply(route, [row], single);
      }
    }
    if (path.endsWith('/rest/v1/audit_log')) return reply(route, [...audit].reverse(), single);
    if (path.endsWith('/rpc/my_staff')) return reply(route, staff ? [staff] : [], false);
    if (path.endsWith('/rpc/staff_list')) return reply(route, team, false);
    if (path.endsWith('/rpc/staff_set')) {
      appointed.push(req.postDataJSON());
      return reply(route, null, false);
    }
    // Two-step sign-in (Supabase auth MFA).
    if (path.endsWith('/auth/v1/user')) return reply(route, user('rep@example.com'), false);
    if (path.endsWith('/auth/v1/logout')) return route.fulfill({ status: 204 });
    if (path.endsWith('/auth/v1/factors') && req.method() === 'POST')
      return reply(route, { id: 'f1', type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' } }, false);
    if (path.endsWith('/auth/v1/factors/f1/challenge')) return reply(route, { id: 'c1', type: 'totp', expires_at: 4102444800 }, false);
    if (path.endsWith('/auth/v1/factors/f1/verify')) {
      if (staff) staff.mfa_ok = true;
      return reply(route, { access_token: fakeJwt('aal2'), refresh_token: 'r2', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: user('rep@example.com') }, false);
    }
    if (path.endsWith('/rest/v1/records')) return reply(route, [], single);
    if (path.endsWith('/rpc/push_records')) return reply(route, (req.postDataJSON()?.changes ?? []).map((c: object, i: number) => ({ ...c, rev: i + 1 })), false);
    if (path.endsWith('/rest/v1/section_templates')) {
      if (req.method() === 'PATCH') {
        const b = req.postDataJSON();
        templateEdits.push(b);
        const t = templates.find((t) => t.id === url.searchParams.get('id')!.replace('eq.', ''))!;
        Object.assign(t, b);
        return reply(route, [{ id: t.id }], false);
      }
      return reply(route, url.searchParams.get('select')?.includes('report_count') && !url.searchParams.get('trimester_id') ? templates : [], single);
    }
    // Encrypted data: the account's wrapped key stays on the "server" across reloads, as in the real table.
    if (path.endsWith('/rest/v1/data_keys')) {
      if (req.method() === 'POST') dataKey = req.postDataJSON();
      return req.method() === 'GET' ? reply(route, dataKey ? [dataKey] : [], false) : route.fulfill({ status: 201, body: '' });
    }
    return route.fulfill({ status: 404, body: '{}' });
  });
  return { rows, appointed, templateEdits };
}

test('a draft is revised, approved by the super admin, and the app picks up the new version', async ({ page, browser }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'owner@example.com');
  const { rows } = mockSupabase(page, { ...OWNER });
  // A student signed in on another device already has the current version.
  const studentPage = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await keepDeviceCopy(studentPage);
  await saveRecoveryCodeWhenAsked(studentPage);
  await unlockWithSavedCodeWhenAsked(studentPage);
  await studentPage.clock.setFixedTime(NOW);
  await signInAs(studentPage, 'student263001@bscse.uiu.ac.bd');
  mockSupabase(studentPage, null, rows);
  await completeProfileWhenAsked(studentPage);
  await studentPage.goto('/#/today');
  await expect(studentPage.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible();

  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'Academic' }).click();
  // The super admin works on every calendar series.
  for (const label of ['Undergraduate calendar', 'Graduate calendar', 'Pharmacy calendar']) await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(`Version ${B}`) })).toBeVisible();

  await page.getByRole('button', { name: 'New draft' }).click();
  await expect(page.getByRole('heading', { name: `Draft based on version ${B}` })).toBeVisible();

  // Add a holiday with the form.
  await page.getByRole('button', { name: 'Holiday', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Add holiday' });
  await form.getByLabel('Title').fill('Special holiday');
  await form.getByLabel('From').fill('2026-11-10');
  await form.getByRole('button', { name: 'Done' }).click();

  // Preview shows the change and the new class counts (Tuesday loses one class: 12 → 11).
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview.getByText('Holiday: Special holiday, Tue, 10 Nov')).toBeVisible();
  await expect(preview.getByText('Tue', { exact: true }).locator('..')).toContainText('11');

  // Mark Shab-e-Barat as moved and still tentative.
  const shab = page.getByRole('listitem').filter({ hasText: 'Shab-e-Barat' });
  await shab.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit holiday' });
  await expect(edit.getByLabel(/Tentative/)).toBeChecked();
  await edit.getByLabel('From').fill('2027-01-23');
  await edit.getByRole('button', { name: 'Done' }).click();
  await expect(preview.getByText(/Shab-e-Barat, Sun, 24 Jan \(tentative\) → Holiday: Shab-e-Barat, Sat, 23 Jan \(tentative\)/)).toBeVisible();

  await page.getByLabel('Change note (shown in the version list)').fill('Revised 03.11.26');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Submitted for approval', { exact: true })).toBeVisible();
  expect(rows.find((r) => r.id !== 'v1')?.status).toBe('submitted');

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(page.getByText('Published. Students will see the update notice.')).toBeVisible();
  expect(rows.find((r) => r.id !== 'v1')).toMatchObject({ status: 'published', version: B + 1 });
  await page.getByRole('tab', { name: 'Audit log' }).click();
  await expect(page.getByRole('heading', { name: 'Audit log' }).locator('..')).toContainText('published');

  // The student's app fetches the new version (on reload) and announces it.
  await studentPage.reload();
  await expect(studentPage.getByRole('status').filter({ hasText: 'Calendar updated' })).toContainText(`version ${B + 1}`);
  await studentPage.context().close();
});

test('a staff account gets the staff console only: no planner, no profile, no syncing', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'owner@example.com');
  mockSupabase(page, { ...OWNER });
  const synced: string[] = [];
  page.on('request', (r) => /\/rest\/v1\/records|\/rpc\/push_records/.test(r.url()) && synced.push(r.url()));
  await page.goto('/#/today');
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  await expect(page.getByText('staff console')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /set up your term/ })).toHaveCount(0);
  await page.goto('/#/calendar');
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  expect(synced).toEqual([]);
});

test('a rep drafts and submits but cannot publish or manage the team', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'rep@example.com');
  mockSupabase(page, { ...UG_REP });
  await page.goto('/#/admin');
  await expect(page.getByText('Rep · Undergraduate calendar')).toBeVisible();
  await page.getByRole('tab', { name: 'Academic' }).click();
  await page.getByRole('button', { name: 'New draft' }).click();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Approve and publish/ })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'People' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Inbox' })).toHaveCount(0);
});

test('staff set up two-step sign-in before the staff tools open', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'rep@example.com', 'aal1');
  mockSupabase(page, { ...UG_REP, mfa_ok: false });
  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Set up two-step sign-in' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  await expect(page.getByText('JBSWY3DPEHPK3PXP')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Academic' })).toHaveCount(0);
  await page.getByLabel('6-digit code').fill('123 456');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByRole('tab', { name: 'Academic' })).toBeVisible();
});

test('the super admin appoints an admin with areas from the Team tab', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'owner@example.com');
  const { appointed } = mockSupabase(page, { ...OWNER });
  await page.goto('/#/admin');
  await page.getByRole('tab', { name: 'People' }).click();
  await expect(page.getByText('owner@example.com (you)')).toBeVisible();
  await expect(page.getByText('Rep · Undergraduate calendar')).toBeVisible();
  const form = page.getByRole('region', { name: 'Appoint an admin or rep' });
  await form.getByLabel('Email').fill('grad-admin@example.com');
  await form.getByRole('button', { name: 'Admin', exact: true }).click();
  await form.getByRole('button', { name: 'Graduate calendar', exact: true }).click();
  await form.getByLabel('Section templates for course codes').fill('mba, emba');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('grad-admin@example.com is now an admin. The change applies right away.')).toBeVisible();
  expect(appointed).toEqual([
    {
      target_email: 'grad-admin@example.com',
      new_role: 'admin',
      new_scopes: [
        { kind: 'calendar', scope: 'graduate' },
        { kind: 'subject', scope: 'MBA' },
        { kind: 'subject', scope: 'EMBA' },
      ],
      new_expires_at: null,
    },
  ]);
});

test('students do not get the staff console', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  mockSupabase(page, null);
  await page.goto('/#/admin');
  // Signed out: sign-in first, and nothing of the staff console.
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Staff/ })).toHaveCount(0);
});

test('the staff screen has no overflow, clipping or overlap from 320px to 1440px', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'owner@example.com');
  mockSupabase(page, { ...OWNER });
  const problems: string[] = [];
  for (const [w, h] of [
    [320, 700],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/#/admin');
    await page.reload();
    await page.getByRole('tab', { name: 'Academic' }).click();
    await page.getByRole('button', { name: new RegExp(`Version ${B}`) }).click();
    await expect(page.getByRole('region', { name: 'Preview' })).toBeVisible();
    problems.push(...(await page.evaluate(audit)).map((p) => `${w}: ${p.kind} ${p.detail}`));
    await page.screenshot({ path: `e2e-screenshots/admin-${w}.png`, fullPage: true });
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('subject staff verify shared section templates in the staff console', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'rep@example.com');
  const { templateEdits } = mockSupabase(page, { role: 'rep', scopes: [{ kind: 'subject', scope: 'CSE' }], mfa_ok: true });
  await page.goto('/#/admin');
  // Tabs follow the ARIA pattern: arrow keys move and select, and the panel is labelled by its tab.
  await page.getByRole('tab', { name: 'Academic' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Email' })).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Email' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Academic', selected: true })).toBeFocused();
  const row = page.getByRole('listitem').filter({ hasText: 'CSE 3421' });
  await expect(row).toContainText('Reported 2×');
  await expect(row).toContainText('Sat+Tue 8:30 AM–9:50 AM · 330');
  await expect(page.getByText('CSEB 101')).toHaveCount(0);
  await row.getByRole('button', { name: 'Verify template CSE 3421 section A' }).click();
  await expect(page.getByRole('status')).toContainText('Marked verified');
  expect(templateEdits).toEqual([{ verified: true }]);
  await expect(row.getByRole('button', { name: 'Unverify template CSE 3421 section A' })).toBeVisible();
});
