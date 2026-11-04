import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Admin panel (update 5): catalog versions, announcements, people, overview, and the new 'area' staff scopes. */
const OWNER = '00000000-0000-4000-8000-0000000000d1';
const CAT_ADMIN = '00000000-0000-4000-8000-0000000000d2';
const CAT_REP = '00000000-0000-4000-8000-0000000000d3';
const CONTENT_ADMIN = '00000000-0000-4000-8000-0000000000d4';
const PEOPLE_ADMIN = '00000000-0000-4000-8000-0000000000d5';
const CSE_241 = '00000000-0000-4000-8000-0000000000d6';
const EEE_233 = '00000000-0000-4000-8000-0000000000d7';
const CAL_ADMIN = '00000000-0000-4000-8000-0000000000d8';

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into private.signup_allowlist (email) select unnest($1::text[])`, [
    ['owner@example.com', 'cat.admin@example.com', 'cat.rep@example.com', 'content@example.com', 'people@example.com', 'cal@example.com'],
  ]);
  await db.query(
    `insert into auth.users (id, email) values ($1, 'owner@example.com'), ($2, 'cat.admin@example.com'), ($3, 'cat.rep@example.com'),
       ($4, 'content@example.com'), ($5, 'people@example.com'), ($6, 'arahman241001@bscse.uiu.ac.bd'), ($7, 'bkhan233044@bseee.uiu.ac.bd'), ($8, 'cal@example.com')`,
    [OWNER, CAT_ADMIN, CAT_REP, CONTENT_ADMIN, PEOPLE_ADMIN, CSE_241, EEE_233, CAL_ADMIN],
  );
  await db.query(`update public.profiles set programme_id = 'cse', intake = '241', setup_complete = true, username = 'arahman' where user_id = $1`, [CSE_241]);
  await db.query(`update public.profiles set programme_id = 'eee', intake = '233', setup_complete = true, username = 'bkhan' where user_id = $1`, [EEE_233]);
  await db.query(
    `insert into public.staff (user_id, role) values ($1, 'super_admin'), ($2, 'admin'), ($3, 'rep'), ($4, 'admin'), ($5, 'admin'), ($6, 'admin')`,
    [OWNER, CAT_ADMIN, CAT_REP, CONTENT_ADMIN, PEOPLE_ADMIN, CAL_ADMIN],
  );
  await db.query(
    `insert into public.staff_scopes (user_id, kind, scope) values ($1, 'area', 'catalog'), ($2, 'area', 'catalog'), ($3, 'area', 'content'), ($4, 'area', 'people'), ($5, 'calendar', 'undergraduate')`,
    [CAT_ADMIN, CAT_REP, CONTENT_ADMIN, PEOPLE_ADMIN, CAL_ADMIN],
  );
});
afterAll(() => db.close());

async function as<T>(user: string | null, fn: (q: PGlite['query']) => Promise<T>, aal = 'aal2'): Promise<T> {
  const role = user ? 'authenticated' : 'anon';
  const claims = JSON.stringify(user ? { sub: user, role, app_metadata: {}, aal } : { role });
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}

const CATALOG = JSON.stringify({ institution: 'uiu', source: 'TEST', schools: [{ id: 'soe', name: 'TEST School', departments: [] }] });
const COURSES = JSON.stringify({ programme: 'cse', curricula: [{ id: 'cse-2023', name: 'TEST', courses: [] }] });

describe('area scopes', () => {
  test("only 'catalog', 'content' and 'people' are areas", async () => {
    await expect(db.query(`insert into public.staff_scopes (user_id, kind, scope) values ($1, 'area', 'billing')`, [CAT_REP])).rejects.toThrow(/staff_scopes_format/);
  });
});

describe('catalog versions', () => {
  let draft = '';
  test('a catalog rep drafts; students and the public see nothing until it is published', async () => {
    const r = await as(CAT_REP, (q) =>
      q<{ id: string; version: number | null }>(`insert into public.catalog_versions (content, note, created_by, version) values ($1, 'TEST draft', $2, 99) returning id, version`, [CATALOG, CAT_REP]),
    );
    draft = r.rows[0]!.id;
    expect(r.rows[0]!.version).toBeNull();
    await as(CAT_REP, (q) => q(`insert into public.catalog_course_files (version_id, programme_id, content) values ($1, 'cse', $2)`, [draft, COURSES]));
    expect((await as(CSE_241, (q) => q(`select id from public.catalog_versions`))).rows).toEqual([]);
    expect((await as(null, (q) => q(`select version_id from public.catalog_course_files`))).rows).toEqual([]);
  });
  test('staff outside the catalog area, and staff without two-step sign-in, cannot draft', async () => {
    await expect(as(CONTENT_ADMIN, (q) => q(`insert into public.catalog_versions (content, created_by) values ($1, $2)`, [CATALOG, CONTENT_ADMIN]))).rejects.toThrow(/row-level security/);
    await expect(as(CAT_REP, (q) => q(`insert into public.catalog_versions (content, created_by) values ($1, $2)`, [CATALOG, CAT_REP]), 'aal1')).rejects.toThrow(/row-level security/);
  });
  test('a rep cannot publish; a catalog admin can, and the version is numbered', async () => {
    await expect(as(CAT_REP, (q) => q(`update public.catalog_versions set status = 'published' where id = $1`, [draft]))).rejects.toThrow(/Only a catalog admin/);
    const r = await as(CAT_ADMIN, (q) => q<{ version: number }>(`update public.catalog_versions set status = 'published' where id = $1 returning version`, [draft]));
    expect(r.rows[0]!.version).toBe(1);
    const seen = await as(null, (q) => q<{ programme_id: string }>(`select programme_id from public.catalog_course_files`));
    expect(seen.rows).toEqual([{ programme_id: 'cse' }]);
  });
  test('a published catalog and its course files never change', async () => {
    const r1 = await as(OWNER, (q) => q(`update public.catalog_versions set note = 'changed' where id = $1`, [draft]));
    expect(r1.affectedRows).toBe(0);
    const r2 = await as(OWNER, (q) => q(`update public.catalog_course_files set content = $2 where version_id = $1`, [draft, COURSES]));
    expect(r2.affectedRows).toBe(0);
    await expect(db.query(`update public.catalog_versions set note = 'changed' where id = $1`, [draft])).rejects.toThrow(/can't be changed/);
  });
  test('every step is in the audit log, which catalog admins can read', async () => {
    const r = await as(CAT_ADMIN, (q) => q<{ action: string }>(`select action from public.audit_log where entity = 'catalog_version' order by id`));
    expect(r.rows.map((x) => x.action)).toEqual(['catalog.draft', 'catalog.published']);
    expect((await as(CONTENT_ADMIN, (q) => q(`select 1 from public.audit_log where entity = 'catalog_version'`))).rows).toEqual([]);
  });
});

describe('announcements', () => {
  let everyone = '';
  test('content staff draft; only content admins publish', async () => {
    const a = await as(CONTENT_ADMIN, (q) =>
      q<{ id: string }>(`insert into public.announcements (title, body, created_by) values ('TEST Exam week', 'Mid-terms start Sunday.', $1) returning id`, [CONTENT_ADMIN]),
    );
    everyone = a.rows[0]!.id;
    const b = await as(CONTENT_ADMIN, (q) =>
      q<{ id: string }>(`insert into public.announcements (title, body, programmes, intakes, created_by) values ('TEST EEE lab', 'Lab moved.', '{eee}', '{233}', $1) returning id`, [CONTENT_ADMIN]),
    );
    await expect(as(CAT_ADMIN, (q) => q(`insert into public.announcements (title, body, created_by) values ('TEST x', 'y', $1)`, [CAT_ADMIN]))).rejects.toThrow(/row-level security/);
    expect((await as(CSE_241, (q) => q(`select id from public.announcements`))).rows).toEqual([]);
    for (const id of [everyone, b.rows[0]!.id]) await as(CONTENT_ADMIN, (q) => q(`update public.announcements set status = 'published' where id = $1`, [id]));
  });
  test('students see only current announcements meant for their programme and intake', async () => {
    const cse = await as(CSE_241, (q) => q<{ title: string }>(`select title from public.announcements order by title`));
    expect(cse.rows.map((r) => r.title)).toEqual(['TEST Exam week']);
    const eee = await as(EEE_233, (q) => q<{ title: string }>(`select title from public.announcements order by title`));
    expect(eee.rows.map((r) => r.title)).toEqual(['TEST EEE lab', 'TEST Exam week']);
    await expect(as(null, (q) => q(`select id from public.announcements`))).rejects.toThrow(/permission denied/);
  });
  test('scheduled ones are hidden; a live one must be taken down before editing', async () => {
    await as(CONTENT_ADMIN, (q) => q(`insert into public.announcements (title, body, starts_at, created_by) values ('TEST Later', 'Soon.', now() + interval '2 days', $1)`, [CONTENT_ADMIN]));
    await as(CONTENT_ADMIN, (q) => q(`update public.announcements set status = 'published' where title = 'TEST Later'`));
    expect((await as(CSE_241, (q) => q<{ title: string }>(`select title from public.announcements`))).rows.map((r) => r.title)).not.toContain('TEST Later');
    await expect(as(CONTENT_ADMIN, (q) => q(`update public.announcements set body = 'changed' where id = $1`, [everyone]))).rejects.toThrow(/Take it down first/);
    await as(CONTENT_ADMIN, (q) => q(`update public.announcements set status = 'archived' where id = $1`, [everyone]));
    expect((await as(CSE_241, (q) => q(`select id from public.announcements`))).rows).toEqual([]);
    const log = await as(CONTENT_ADMIN, (q) => q<{ action: string }>(`select action from public.audit_log where entity_id = $1 order by id`, [everyone]));
    expect(log.rows.map((x) => x.action)).toEqual(['announcement.draft', 'announcement.published', 'announcement.archived']);
  });
  test('bad audiences are refused', async () => {
    await expect(as(CONTENT_ADMIN, (q) => q(`insert into public.announcements (title, body, intakes, created_by) values ('TEST x', 'y', '{2024}', $1)`, [CONTENT_ADMIN]))).rejects.toThrow(/check constraint/);
  });
});

describe('people', () => {
  test('only people admins search, by username or email (3+ characters)', async () => {
    await expect(as(CAT_ADMIN, (q) => q(`select * from public.people_search('arahman')`))).rejects.toThrow(/Only a people admin/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select * from public.people_search('ar')`))).rejects.toThrow(/at least 3/);
    const r = await as(PEOPLE_ADMIN, (q) => q<{ username: string; programme_id: string; suspended: boolean }>(`select username, programme_id, suspended from public.people_search('ARAHMAN')`));
    expect(r.rows).toEqual([{ username: 'arahman', programme_id: 'cse', suspended: false }]);
  });
  test('suspending needs a reason, signs the student out, and is audited; staff accounts are refused', async () => {
    await db.query(`insert into auth.sessions (user_id) values ($1)`, [EEE_233]);
    await db.query(`insert into auth.refresh_tokens (token, user_id) values ('TEST', $1)`, [EEE_233]);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_suspend($1, true, '')`, [EEE_233]))).rejects.toThrow(/Give a reason/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_suspend($1, true, 'TEST')`, [CAT_REP]))).rejects.toThrow(/staff account/);
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_suspend($1, true, 'TEST spam reports')`, [EEE_233]));
    const u = await db.query<{ banned: boolean }>(`select banned_until > now() as banned from auth.users where id = $1`, [EEE_233]);
    expect(u.rows[0]!.banned).toBe(true);
    expect((await db.query(`select 1 from auth.sessions where user_id = $1`, [EEE_233])).rows).toEqual([]);
    expect((await db.query(`select 1 from auth.refresh_tokens where user_id = $1`, [EEE_233])).rows).toEqual([]);
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_suspend($1, false, 'TEST appeal accepted')`, [EEE_233]));
    const log = await as(PEOPLE_ADMIN, (q) => q<{ action: string }>(`select action from public.audit_log where entity = 'user' and entity_id = $1 order by id`, [EEE_233]));
    expect(log.rows.map((x) => x.action)).toEqual(['person.suspended', 'person.restored']);
  });
});

describe('overview', () => {
  test('counts only what the caller may see; students get nothing', async () => {
    const owner = await as(OWNER, (q) => q<{ o: Record<string, number> }>(`select public.staff_overview() as o`));
    expect(Object.keys(owner.rows[0]!.o).sort()).toEqual(['accounts', 'accounts_this_week', 'announcements_live', 'calendar_drafts', 'catalog_drafts', 'data_requests_due', 'data_requests_open', 'removal_requests', 'removals_scheduled', 'reports_new', 'reports_open', 'setup_unfinished']);
    const cal = await as(CAL_ADMIN, (q) => q<{ o: Record<string, number> }>(`select public.staff_overview() as o`));
    expect(Object.keys(cal.rows[0]!.o).sort()).toEqual(['calendar_drafts', 'reports_new', 'reports_open']);
    await expect(as(CSE_241, (q) => q(`select public.staff_overview()`))).rejects.toThrow(/Staff only/);
  });
});
