import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/**
 * Admin features releases 2 and 3: sign-out, two-step reset, password reset, usernames, site settings (notice,
 * maintenance, sign-ups, feature switches), usage counts, audit export, data requests. TEST DATA ONLY.
 */
const OWNER = '00000000-0000-4000-8000-0000000000f1';
const PEOPLE_ADMIN = '00000000-0000-4000-8000-0000000000f2';
const CONTENT_ADMIN = '00000000-0000-4000-8000-0000000000f3';
const REP = '00000000-0000-4000-8000-0000000000f4';
const S1 = '00000000-0000-4000-8000-0000000000f5';
const S2 = '00000000-0000-4000-8000-0000000000f6';

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into private.signup_allowlist (email) select unnest($1::text[])`, [['owner@example.com', 'people@example.com', 'content@example.com', 'rep@example.com']]);
  await db.query(
    `insert into auth.users (id, email, last_sign_in_at) values ($1, 'owner@example.com', now()), ($2, 'people@example.com', now()), ($3, 'content@example.com', now()),
       ($4, 'rep@example.com', now()), ($5, 'tsone263001@bscse.uiu.ac.bd', now() - interval '20 days'), ($6, 'tstwo263002@bscse.uiu.ac.bd', null)`,
    [OWNER, PEOPLE_ADMIN, CONTENT_ADMIN, REP, S1, S2],
  );
  await db.query(`update public.profiles set programme_id = 'cse', intake = '263', setup_complete = true, username = 'tsone' where user_id = $1`, [S1]);
  await db.query(`insert into public.staff (user_id, role) values ($1, 'super_admin'), ($2, 'admin'), ($3, 'admin'), ($4, 'rep')`, [OWNER, PEOPLE_ADMIN, CONTENT_ADMIN, REP]);
  await db.query(`insert into public.staff_scopes (user_id, kind, scope) values ($1, 'area', 'people'), ($2, 'area', 'content'), ($3, 'area', 'content')`, [PEOPLE_ADMIN, CONTENT_ADMIN, REP]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [REP]);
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
const lastAction = async () => (await db.query<{ action: string }>(`select action from public.audit_log order by id desc limit 1`)).rows[0]!.action;

describe('site settings (F10, F11, F12)', () => {
  test('everyone reads them, signed out too; only the super admin writes, with checks, and it is logged', async () => {
    const anon = await as(null, (q) => q<{ key: string }>(`select key from public.site_settings order by key`));
    expect(anon.rows.map((r) => r.key)).toEqual(['features', 'maintenance', 'notice', 'signups']);
    await expect(as(null, (q) => q(`update public.site_settings set value = '{}' where key = 'notice'`))).rejects.toThrow();
    await expect(as(CONTENT_ADMIN, (q) => q(`select public.site_set('notice', '{"text":"TEST"}')`))).rejects.toThrow(/Only the super admin/);
    await expect(as(OWNER, (q) => q(`select public.site_set('notice', $1)`, [JSON.stringify({ text: 'x'.repeat(301) })]))).rejects.toThrow(/300 characters/);
    await expect(
      as(OWNER, (q) => q(`select public.site_set('notice', $1)`, [JSON.stringify({ text: 'TEST', starts_at: '2026-11-06T00:00:00Z', ends_at: '2026-11-05T00:00:00Z' })])),
    ).rejects.toThrow(/end after it starts/);
    await as(OWNER, (q) => q(`select public.site_set('notice', $1)`, [JSON.stringify({ text: '  TEST maintenance tonight  ', starts_at: null, ends_at: null, extra: 'dropped' })]));
    const n = await as(null, (q) => q<{ value: Record<string, unknown> }>(`select value from public.site_settings where key = 'notice'`));
    expect(n.rows[0]!.value).toEqual({ text: 'TEST maintenance tonight', starts_at: null, ends_at: null });
    expect(await lastAction()).toBe('site.notice');
    await expect(as(OWNER, (q) => q(`select public.site_set('features', '{"push": "yes"}')`))).rejects.toThrow(/Unknown feature switch/);
    await as(OWNER, (q) => q(`select public.site_set('features', '{"push": false}')`));
    const f = await as(null, (q) => q<{ value: Record<string, boolean> }>(`select value from public.site_settings where key = 'features'`));
    expect(f.rows[0]!.value).toEqual({ push: false, feedback_screenshots: true, offered_sections: true });
  });
  test('paused sign-ups refuse new accounts (allowlisted ones still work); blocked addresses never sign up', async () => {
    await as(OWNER, (q) => q(`select public.site_set('signups', '{"paused": true}')`));
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'tnew263009@bscse.uiu.ac.bd')`)).rejects.toThrow(/sign-ups are paused/);
    await as(OWNER, (q) => q(`select public.signup_allow('helper@example.com', true, 'TEST staff')`));
    await db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'helper@example.com')`);
    await as(OWNER, (q) => q(`select public.site_set('signups', '{"paused": false}')`));
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.signup_block('spam263000@bscse.uiu.ac.bd', true, 'TEST spam')`))).rejects.toThrow(/Only the super admin/);
    await expect(as(OWNER, (q) => q(`select public.signup_block('spam263000@bscse.uiu.ac.bd', true, '')`))).rejects.toThrow(/Give a reason/);
    await as(OWNER, (q) => q(`select public.signup_block('Spam263000@bscse.uiu.ac.bd', true, 'TEST spam')`));
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'spam263000@bscse.uiu.ac.bd')`)).rejects.toThrow(/can't be used/);
    const lists = await as(OWNER, (q) => q<{ list: string; email: string }>(`select list, email from public.signup_lists()`));
    expect(lists.rows).toContainEqual({ list: 'blocked', email: 'spam263000@bscse.uiu.ac.bd' });
    expect(lists.rows).toContainEqual({ list: 'allowed', email: 'helper@example.com' });
    await as(OWNER, (q) => q(`select public.signup_block('spam263000@bscse.uiu.ac.bd', false)`));
    expect(await lastAction()).toBe('signup.unblocked');
  });
});

describe('account actions (F6–F9)', () => {
  test('sign out everywhere: people admins on students; staff accounts only by the super admin; never yourself or the super admin', async () => {
    await db.query(`insert into auth.sessions (user_id) values ($1), ($2)`, [S1, REP]);
    await expect(as(CONTENT_ADMIN, (q) => q(`select public.people_sign_out($1, 'TEST lost phone')`, [S1]))).rejects.toThrow(/Only a people admin/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_sign_out($1, 'x')`, [S1]))).rejects.toThrow(/Give a reason/);
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_sign_out($1, 'TEST lost phone')`, [S1]));
    expect((await db.query(`select 1 from auth.sessions where user_id = $1`, [S1])).rows).toEqual([]);
    expect(await lastAction()).toBe('person.signed_out');
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_sign_out($1, 'TEST')`, [REP]))).rejects.toThrow(/only the super admin/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_sign_out($1, 'TEST')`, [OWNER]))).rejects.toThrow(/super admin's account/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_sign_out($1, 'TEST')`, [PEOPLE_ADMIN]))).rejects.toThrow(/your own account/);
    await as(OWNER, (q) => q(`select public.people_sign_out($1, 'TEST shared computer')`, [REP]));
  });
  test('password reset: logged, returns the address, at most 3 an hour', async () => {
    const r = await as(PEOPLE_ADMIN, (q) => q<{ e: string }>(`select public.people_password_reset($1) as e`, [S1]));
    expect(r.rows[0]!.e).toBe('tsone263001@bscse.uiu.ac.bd');
    expect(await lastAction()).toBe('person.password_reset_sent');
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_password_reset($1)`, [S1]));
    await as(PEOPLE_ADMIN, (q) => q(`select public.people_password_reset($1)`, [S1]));
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_password_reset($1)`, [S1]))).rejects.toThrow(/several times in the last hour/);
  });
  test('usernames: an admin releases one; only the super admin reserves; a reserved name can’t be taken', async () => {
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.people_release_username($1, 'TEST impersonation', true)`, [S1]))).rejects.toThrow(/Only the super admin reserves/);
    await as(OWNER, (q) => q(`select public.people_release_username($1, 'TEST impersonation', true)`, [S1]));
    expect((await db.query<{ username: string | null }>(`select username from public.profiles where user_id = $1`, [S1])).rows[0]!.username).toBeNull();
    expect((await db.query(`select 1 from private.reserved_usernames where name = 'tsone'`)).rows).toHaveLength(1);
    await expect(as(S2, (q) => q(`select public.set_username('tsone')`))).rejects.toThrow(/reserved/);
    await expect(as(OWNER, (q) => q(`select public.people_release_username($1, 'TEST again')`, [S1]))).rejects.toThrow(/no username/);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.username_reserve('newname', true, 'TEST')`))).rejects.toThrow(/Only the super admin/);
    await expect(as(OWNER, (q) => q(`select public.username_reserve('1bad', true, 'TEST')`))).rejects.toThrow(/possible username/);
    await as(OWNER, (q) => q(`select public.username_reserve('tsone', false, 'TEST freed')`));
    await as(S1, (q) => q(`select public.set_username('tsone')`));
    await expect(as(OWNER, (q) => q(`select public.username_reserve('tsone', true, 'TEST')`))).rejects.toThrow(/Someone uses that name now/);
    const names = await as(OWNER, (q) => q<{ name: string }>(`select name from public.reserved_usernames_list()`));
    expect(names.rows.map((r) => r.name)).toContain('admin');
  });
  test('two-step reset: super admin only, staff accounts only; signs them out', async () => {
    await db.query(`insert into auth.sessions (user_id) values ($1)`, [REP]);
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.staff_reset_two_step($1, 'TEST lost phone')`, [REP]))).rejects.toThrow(/Only the super admin/);
    await expect(as(OWNER, (q) => q(`select public.staff_reset_two_step($1, 'TEST')`, [S1]))).rejects.toThrow(/isn't a staff account/);
    await as(OWNER, (q) => q(`select public.staff_reset_two_step($1, 'TEST lost phone')`, [REP]));
    expect((await db.query(`select 1 from auth.mfa_factors where user_id = $1`, [REP])).rows).toEqual([]);
    expect((await db.query(`select 1 from auth.sessions where user_id = $1`, [REP])).rows).toEqual([]);
    expect(await lastAction()).toBe('staff.two_step_reset');
  });
});

describe('usage, audit export, data requests (F13–F15)', () => {
  test('usage: counts only, for admins', async () => {
    await expect(as(REP, (q) => q(`select public.staff_usage()`))).rejects.toThrow(/Only admins/);
    const u = await as(CONTENT_ADMIN, (q) => q<{ u: Record<string, unknown> }>(`select public.staff_usage() as u`));
    const usage = u.rows[0]!.u;
    expect(Number(usage.students)).toBe(Number(usage.accounts) - 4);
    expect(Number(usage.active_30d)).toBeGreaterThanOrEqual(5);
    expect(usage.by_programme).toMatchObject({ cse: 2 });
    expect(JSON.stringify(usage)).not.toContain('@'); // no addresses, nothing per student
  });
  test('exporting the audit log is logged', async () => {
    await expect(as(S1, (q) => q(`select public.audit_note_export(10, '{}')`))).rejects.toThrow(/Staff only/);
    await as(REP, (q) => q(`select public.audit_note_export(12, '{"action":"person"}')`));
    expect(await lastAction()).toBe('audit.exported');
  });
  test('data requests: super admin only, due in 30 days, declines need a note', async () => {
    await expect(as(PEOPLE_ADMIN, (q) => q(`select public.data_requests_list()`))).rejects.toThrow(/Only the super admin/);
    await expect(as(OWNER, (q) => q(`select public.data_request_save(null, 'nope', 'copy', current_date, null, 'open', '')`))).rejects.toThrow(/email address/);
    await expect(as(OWNER, (q) => q(`select public.data_request_save(null, 'a@b.cd', 'copy', current_date + 2, null, 'open', '')`))).rejects.toThrow(/future/);
    const id = (await as(OWNER, (q) => q<{ id: string }>(`select public.data_request_save(null, 'TSOne263001@bscse.uiu.ac.bd', 'copy', '2026-11-01', null, 'open', 'TEST by email') as id`))).rows[0]!.id;
    const row = await as(OWNER, (q) => q<{ email: string; due_on: string; status: string }>(`select email, due_on::text, status from public.data_requests_list()`));
    expect(row.rows[0]).toEqual({ email: 'tsone263001@bscse.uiu.ac.bd', due_on: '2026-12-01', status: 'open' });
    await expect(as(OWNER, (q) => q(`select public.data_request_save($1, 'tsone263001@bscse.uiu.ac.bd', 'copy', '2026-11-01', null, 'declined', '')`, [id]))).rejects.toThrow(/why it was declined/);
    await as(OWNER, (q) => q(`select public.data_request_save($1, 'tsone263001@bscse.uiu.ac.bd', 'copy', '2026-11-01', null, 'done', 'TEST sent export steps')`, [id]));
    expect(await lastAction()).toBe('data_request.done');
    const o = await as(OWNER, (q) => q<{ o: Record<string, number> }>(`select public.staff_overview() as o`));
    expect(Number(o.rows[0]!.o.data_requests_open)).toBe(0);
  });
});
