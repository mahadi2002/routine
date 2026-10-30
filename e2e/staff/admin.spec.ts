import type { Page, Route } from '@playwright/test';
import { expect, test } from '../test';
import { readFileSync } from 'node:fs';
import { audit } from '../audit';

/**
 * Calendar admin UI against a stateful mock of the Supabase REST API.
 * The server-side rules (RLS, workflow, version numbers, audit) are tested on the real SQL
 * in supabase/tests/calendar.test.ts; this covers the screens: draft → edit rules → preview →
 * submit → approve → students get the new version.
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

function fakeJwt(role: string): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'admin-1', role: 'authenticated', exp: 4102444800, app_metadata: { role } })}.sig`;
}

async function signInAs(page: Page, role: 'admin' | 'editor') {
  const token = fakeJwt(role);
  const session = {
    access_token: token,
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: 4102444800,
    user: { id: 'admin-1', aud: 'authenticated', role: 'authenticated', email: `${role}@example.com`, app_metadata: { role }, user_metadata: { has_password: true }, created_at: NOW.toISOString() },
  };
  await page.addInitScript((s) => localStorage.setItem('sb-127-auth-token', JSON.stringify(s)), session);
}

/** The bundled calendar is the latest published version; the server mock starts from it. */
const B: number = JSON.parse(readFileSync('data/calendars/uiu-263.json', 'utf8')).version.version;

function mockSupabase(page: Page) {
  const v1 = JSON.parse(readFileSync('data/calendars/uiu-263.json', 'utf8')).version;
  const rows: Row[] = [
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
    if (path.endsWith('/rpc/list_staff')) return reply(route, [{ email: 'admin@example.com', role: 'admin' }], false);
    if (path.endsWith('/rest/v1/records')) return reply(route, [], single);
    if (path.endsWith('/rpc/push_records')) return reply(route, (req.postDataJSON()?.changes ?? []).map((c: object, i: number) => ({ ...c, rev: i + 1 })), false);
    if (path.endsWith('/rest/v1/section_templates')) return reply(route, [], single);
    return route.fulfill({ status: 404, body: '{}' });
  });
  return rows;
}

test('a rep drafts a revision, the admin approves it, and the app picks up the new version', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'admin');
  const rows = mockSupabase(page);

  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Calendar admin' })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: 'Audit log' }).locator('..')).toContainText('published');

  // The app fetches the new version (on reload) and announces it.
  await page.reload();
  await page.goto('/#/today');
  await expect(page.getByRole('status').filter({ hasText: 'Calendar updated' })).toContainText(`version ${B + 1}`);
});

test('an editor (rep) cannot see the approve buttons', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'editor');
  mockSupabase(page);
  await page.goto('/#/admin');
  await page.getByRole('button', { name: 'New draft' }).click();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Approve and publish/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Reps' })).toHaveCount(0);
});

test('students do not get the admin page', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  mockSupabase(page);
  await page.goto('/#/admin');
  await page.getByRole('button', { name: 'Continue without an account' }).click();
  await expect(page.getByText('This page is for reps and the admin.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Calendar admin/ })).toHaveCount(0);
});

test('the admin screen has no overflow, clipping or overlap from 320px to 1440px', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await signInAs(page, 'admin');
  mockSupabase(page);
  const problems: string[] = [];
  for (const [w, h] of [
    [320, 700],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/#/today');
    await page.goto('/#/admin');
    await page.getByRole('button', { name: new RegExp(`Version ${B}`) }).click();
    await expect(page.getByRole('region', { name: 'Preview' })).toBeVisible();
    problems.push(...(await page.evaluate(audit)).map((p) => `${w}: ${p.kind} ${p.detail}`));
    await page.screenshot({ path: `e2e-screenshots/admin-${w}.png`, fullPage: true });
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
