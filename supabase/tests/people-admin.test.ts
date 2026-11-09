import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/**
 * Admin features release 1 (owner decisions 4 Nov 2026): the user list, a person's account details (logged), removal
 * by the super admin (30-day grace or now), removal requests from admins that the super admin decides, and admins
 * managing reps in any area. TEST DATA ONLY.
 */
const OWNER = '00000000-0000-4000-8000-0000000000e1';
const PEOPLE_ADMIN = '00000000-0000-4000-8000-0000000000e2';
const CONTENT_ADMIN = '00000000-0000-4000-8000-0000000000e3';
const CAL_REP = '00000000-0000-4000-8000-0000000000e4';
const S1 = '00000000-0000-4000-8000-0000000000e5';
const S2 = '00000000-0000-4000-8000-0000000000e6';
const S3 = '00000000-0000-4000-8000-0000000000e7';
const NEWBIE = '00000000-0000-4000-8000-0000000000e8';

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into private.signup_allowlist (email) select unnest($1::text[])`, [
    ['owner@example.com', 'people@example.com', 'content@example.com', 'calrep@example.com', 'newbie@example.com'],
  ]);
  await db.query(
    `insert into auth.users (id, email) values ($1, 'owner@example.com'), ($2, 'people@example.com'), ($3, 'content@example.com'), ($4, 'calrep@example.com'),
       ($5, 'tone263001@bscse.uiu.ac.bd'), ($6, 'ttwo263002@bscse.uiu.ac.bd'), ($7, 'tthree233003@bseee.uiu.ac.bd'), ($8, 'newbie@example.com')`,
    [OWNER, PEOPLE_ADMIN, CONTENT_ADMIN, CAL_REP, S1, S2, S3, NEWBIE],
  );
  await db.query(`update public.profiles set programme_id = 'cse', intake = '263', setup_complete = true, username = 'tone' where user_id = $1`, [S1]);
  await db.query(`update public.profiles set programme_id = 'cse', intake = '263', setup_complete = false where user_id = $1`, [S2]);
  await db.query(`update public.profiles set programme_id = 'eee', intake = '233', setup_complete = true, username = 'tthree' where user_id = $1`, [S3]);
  await db.query(`insert into public.staff (user_id, role) values ($1, 'super_admin'), ($2, 'admin'), ($3, 'admin'), ($4, 'rep')`, [OWNER, PEOPLE_ADMIN, CONTENT_ADMIN, CAL_REP]);
  await db.query(
    `insert into public.staff_scopes (user_id, kind, scope) values ($1, 'area', 'people'), ($2, 'area', 'content'), ($3, 'calendar', 'undergraduate')`,
    [PEOPLE_ADMIN, CONTENT_ADMIN, CAL_REP],
  );
  await db.query(`insert into auth.mfa_factors (user_id, status) select unnest($1::uuid[]), 'verified'`, [[CAL_REP, NEWBIE]]);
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
const actions = async (uid: string) =>
  (await db.query<{ action: string }>(`select action from public.audit_log where entity = 'user' and entity_id = $1 order by id`, [uid])).rows.map((r) => r.action);
const banned = async (uid: string) => (await db.query<{ b: boolean }>(`select coalesce(banned_until > now(), false) as b from auth.users where id = $1`, [uid])).rows[0]!.b;

describe('user list and details (F1, F2)', () => {
  test('only the super admin and people admins see accounts; filters and paging work', async () => {
    await expect(as(CONTENT_ADMIN, (q) => q(`select * from public.people_list()`))).rejects.toThrow(/Only a people admin/);
    await expect(as(S1, (q) => q(`select * from public.people_list()`))).rejects.toThrow(/Only a people admin/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select * from public.people_list()`), 'aal1')).rejects.toThrow(/Only a people admin/);
    const all = await as(PEOPLE_ADMIN, (q) => q<{ email: string; total: number }>(`select email, total from public.people_list()`));
    expect(all.rows).toHaveLength(8);
    expect(Number(all.rows[0]!.total)).toBe(8);
    const cse = await as(OWNER, (q) => q<{ email: string }>(`select email from public.people_list(null, 'cse') order by email`));
    expect(cse.rows.map((r) => r.email)).toEqual(['tone263001@bscse.uiu.ac.bd', 'ttwo263002@bscse.uiu.ac.bd']);
    const unfinished = await as(OWNER, (q) => q<{ email: string }>(`select email from public.people_list(null, null, 'setup_unfinished')`));
    expect(unfinished.rows.map((r) => r.email)).toContain('ttwo263002@bscse.uiu.ac.bd');
    const staff = await as(OWNER, (q) => q<{ email: string }>(`select email from public.people_list(null, null, 'staff')`));
    expect(staff.rows).toHaveLength(4);
    const page = await as(OWNER, (q) => q<{ email: string; total: number }>(`select email, total from public.people_list(null, null, 'all', 3, 3)`));
    expect([page.rows.length, Number(page.rows[0]!.total)]).toEqual([3, 8]);
    const search = await as(OWNER, (q) => q<{ username: string }>(`select username from public.people_list('TONE')`));
    expect(search.rows).toEqual([{ username: 'tone' }]);
  });
  test('details are account information only, and opening them is logged', async () => {
    const d = await as(PEOPLE_ADMIN, (q) => q<{ d: Record<string, unknown> }>(`select public.people_detail($1) as d`, [S1]));
    expect(d.rows[0]!.d).toMatchObject({ email: 'tone263001@bscse.uiu.ac.bd', username: 'tone', programme_id: 'cse', setup_complete: true, suspended: false, two_step: false, removal: null });
    expect(Object.keys(d.rows[0]!.d)).not.toContain('data');
    expect(await actions(S1)).toEqual(['person.viewed']);
    await expect(as(CONTENT_ADMIN, (q) => q(`select public.people_detail($1)`, [S1]))).rejects.toThrow(/Only a people admin/);
  });
});

describe('removal (F3, F4)', () => {
  test('an admin asks; the super admin approves: 30 days, signed out, restorable', async () => {
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_remove($1, 'TEST spam', false)`, [S1]))).rejects.toThrow(/Only the super admin removes/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_request_removal($1, 'x')`, [S1]))).rejects.toThrow(/Give a reason/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_request_removal($1, 'TEST staff')`, [CAL_REP]))).rejects.toThrow(/staff account/);
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_request_removal($1, 'TEST fake account')`, [S1]));
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_request_removal($1, 'TEST again')`, [S1]))).rejects.toThrow(/already asked for/);
    expect(await banned(S1)).toBe(false); // a request alone doesn't touch the account
    const mine = await as(PEOPLE_ADMIN, (q) => q<{ id: string; status: string }>(`select id, status from public.people_removals()`));
    expect(mine.rows.map((r) => r.status)).toEqual(['requested']);
    const owner = await as(OWNER, (q) => q<{ o: Record<string, number> }>(`select public.staff_overview() as o`));
    expect(Number(owner.rows[0]!.o.removal_requests)).toBe(1);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_decide_removal($1, true)`, [mine.rows[0]!.id]))).rejects.toThrow(/Only the super admin decides/);
    await db.query(`insert into auth.sessions (user_id) values ($1)`, [S1]);
    await as(OWNER, (q) => q(`select public.people_decide_removal($1, true, 'TEST agreed')`, [mine.rows[0]!.id]));
    expect(await banned(S1)).toBe(true);
    expect((await db.query<{ v: string }>(`select banned_until::text as v from auth.users where id = $1`, [S1])).rows[0]!.v).not.toBe('infinity'); // Supabase Auth can't read it
    expect((await db.query(`select 1 from auth.sessions where user_id = $1`, [S1])).rows).toEqual([]);
    const after = await db.query<{ status: string; days: number }>(`select status, round(extract(epoch from remove_after - now()) / 86400) as days from public.account_removals where user_id = $1`, [S1]);
    expect(after.rows[0]).toMatchObject({ status: 'scheduled' });
    expect(Number(after.rows[0]!.days)).toBe(30);
    // Nothing is due yet; restoring lets them back in.
    expect((await db.query(`select * from public.removals_due()`)).rows).toEqual([]);
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_cancel_removal($1, 'TEST mistaken')`, [S1]));
    expect(await banned(S1)).toBe(false);
    expect(await actions(S1)).toEqual(['person.viewed', 'person.removal_requested', 'person.removal_approved', 'person.removal_cancelled']);
  });
  test('a declined request needs a reason; requests lapse after 14 days', async () => {
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_request_removal($1, 'TEST duplicate')`, [S2]));
    const id = (await db.query<{ id: string }>(`select id from public.account_removals where user_id = $1 and status = 'requested'`, [S2])).rows[0]!.id;
    await expect(as(OWNER, (q) => q(`select public.people_decide_removal($1, false)`, [id]))).rejects.toThrow(/Say why/);
    await as(OWNER, (q) => q(`select public.people_decide_removal($1, false, 'TEST real student')`, [id]));
    expect(await banned(S2)).toBe(false);
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_request_removal($1, 'TEST second try')`, [S2]));
    await db.query(`update public.account_removals set requested_at = now() - interval '15 days' where user_id = $1 and status = 'requested'`, [S2]);
    const late = (await db.query<{ id: string }>(`select id from public.account_removals where user_id = $1 and reason = 'TEST second try'`, [S2])).rows[0]!.id;
    await expect(as(OWNER, (q) => q(`select public.people_decide_removal($1, true)`, [late]))).rejects.toThrow(/lapsed after 14 days/);
  });
  test('the super admin removes directly: now, or with 30 days; staff and themself are refused', async () => {
    await expect(as(OWNER, (q) => q(`select public.people_remove($1, 'TEST', true)`, [CAL_REP]))).rejects.toThrow(/staff account/);
    await expect(as(OWNER, (q) => q(`select public.people_remove($1, 'TEST', true)`, [OWNER]))).rejects.toThrow(/staff account/);
    await as(OWNER, (q) => q(`select public.people_remove($1, 'TEST spam', true)`, [S3]));
    expect(await banned(S3)).toBe(true);
    const due = await db.query<{ id: string; user_id: string }>(`select * from public.removals_due()`);
    expect(due.rows.map((r) => r.user_id)).toEqual([S3]);
    // Only the service role finishes it.
    await expect(as(OWNER, (q) => q(`select public.removal_done($1)`, [due.rows[0]!.id]))).rejects.toThrow();
    await db.query(`select public.removal_done($1)`, [due.rows[0]!.id]);
    expect((await db.query<{ status: string }>(`select status from public.account_removals where id = $1`, [due.rows[0]!.id])).rows[0]!.status).toBe('done');
    expect(await actions(S3)).toEqual(['person.removal_now', 'person.removed']);
  });
});

describe('staff powers (F5)', () => {
  test('admins appoint reps in any area, never admins; only the super admin changes admins', async () => {
    await as(CONTENT_ADMIN, (q) => q(`select public.staff_set('newbie@example.com', 'rep', '[{"kind":"calendar","scope":"graduate"}]'::jsonb)`));
    expect((await db.query<{ role: string }>(`select role from public.staff where user_id = $1`, [NEWBIE])).rows[0]!.role).toBe('rep');
    // A rep anyone appointed can be changed and removed by any admin.
    await as(PEOPLE_ADMIN, (q) => q(`select public.staff_set('newbie@example.com', 'rep', '[{"kind":"area","scope":"catalog"}]'::jsonb)`));
    await expect(as(CONTENT_ADMIN, (q) => q(`select public.staff_set('newbie@example.com', 'admin', '[{"kind":"area","scope":"content"}]'::jsonb)`))).rejects.toThrow(
      /only the super admin can appoint admins/,
    );
    await expect(as(CONTENT_ADMIN, (q) => q(`select public.staff_set('people@example.com', 'rep', '[{"kind":"area","scope":"content"}]'::jsonb)`))).rejects.toThrow(
      /only the super admin can change an admin/,
    );
    await expect(as(CONTENT_ADMIN, (q) => q(`select public.staff_remove($1)`, [PEOPLE_ADMIN]))).rejects.toThrow(/cannot remove this person/);
    const team = await as(CONTENT_ADMIN, (q) => q<{ email: string }>(`select email from public.staff_list() order by email`));
    expect(team.rows.map((r) => r.email)).toEqual(['calrep@example.com', 'content@example.com', 'newbie@example.com']);
    await as(CONTENT_ADMIN, (q) => q(`select public.staff_remove($1)`, [NEWBIE]));
    await as(OWNER, (q) => q(`select public.staff_set('newbie@example.com', 'admin', '[{"kind":"area","scope":"content"}]'::jsonb)`));
    expect((await db.query<{ role: string }>(`select role from public.staff where user_id = $1`, [NEWBIE])).rows[0]!.role).toBe('admin');
  });
});
