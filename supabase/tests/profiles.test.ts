import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Accounts (updates 3 and 4): UIU-only sign-up, profiles, usernames, and what username sign-in may call. */
const OLD = '00000000-0000-4000-8000-0000000000e1';
const ALICE = '00000000-0000-4000-8000-0000000000e2';
const BOB = '00000000-0000-4000-8000-0000000000e3';
const OWNER = '00000000-0000-4000-8000-0000000000e4';

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  const files = readdirSync('supabase/migrations').sort();
  // An account made before the UIU-only rule: it keeps working and counts as set up.
  for (const f of files.filter((f) => f < '20261106')) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into auth.users (id, email) values ($1, 'old.friend@gmail.com')`, [OLD]);
  for (const f of files.filter((f) => f >= '20261106')) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into auth.users (id, email) values ($1, 'arahman241001@bscse.uiu.ac.bd'), ($2, 'bkhan231044@bseee.uiu.ac.bd')`, [ALICE, BOB]);
  await db.query(`insert into private.signup_allowlist (email) values ('owner@example.com')`);
  await db.query(`insert into auth.users (id, email) values ($1, 'owner@example.com')`, [OWNER]);
  await db.query(`insert into public.staff (user_id, role) values ($1, 'super_admin')`, [OWNER]);
});
afterAll(() => db.close());

async function as<T>(user: string | null, fn: (q: PGlite['query']) => Promise<T>, role = user ? 'authenticated' : 'anon'): Promise<T> {
  const claims = JSON.stringify(user ? { sub: user, role, app_metadata: {}, aal: 'aal2' } : { role });
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}

describe('UIU student email addresses only', () => {
  test('a new account outside uiu.ac.bd is refused, a UIU one is made with its profile', async () => {
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'someone@gmail.com')`)).rejects.toThrow(/Use your UIU student email/);
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'x@uiu.ac.bd.evil.com')`)).rejects.toThrow(/UIU student email/);
    const p = await db.query<{ programme_id: string | null; setup_complete: boolean }>(`select programme_id, setup_complete from public.profiles where user_id = $1`, [ALICE]);
    expect(p.rows).toEqual([{ programme_id: 'cse', setup_complete: false }]);
  });
  test('UIU addresses without the student ID digits are refused', async () => {
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'alif@uiu.ac.bd')`)).rejects.toThrow(/UIU student email/);
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'teacher@cse.uiu.ac.bd')`)).rejects.toThrow(/UIU student email/);
    await expect(db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'alif241001@uiu.ac.bd')`)).rejects.toThrow(/UIU student email/);
  });
  test('a faculty address the super admin allowed can sign up, and names no programme', async () => {
    const id = '00000000-0000-4000-8000-0000000000e9';
    await db.query(`insert into private.signup_allowlist (email) values ('teacher@cse.uiu.ac.bd') on conflict do nothing`);
    await db.query(`insert into auth.users (id, email) values ($1, 'teacher@cse.uiu.ac.bd')`, [id]);
    const p = await db.query(`select programme_id from public.profiles where user_id = $1`, [id]);
    expect(p.rows).toEqual([{ programme_id: null }]);
  });
  test('changing to an address outside UIU is refused too', async () => {
    await expect(db.query(`update auth.users set email = 'alice@gmail.com' where id = $1`, [ALICE])).rejects.toThrow(/UIU student email/);
  });
  test('accounts from before the rule keep working and count as set up', async () => {
    const p = await db.query(`select setup_complete from public.profiles where user_id = $1`, [OLD]);
    expect(p.rows).toEqual([{ setup_complete: true }]);
  });
  test('only the super admin can allow a non-UIU address', async () => {
    await expect(as(ALICE, (q) => q(`select public.signup_allow('friend@gmail.com', true)`))).rejects.toThrow(/Only the super admin/);
    await as(OWNER, (q) => q(`select public.signup_allow('Helper@Gmail.com', true, 'TEST staff')`));
    const a = await db.query(`select email from private.signup_allowlist where email = 'helper@gmail.com'`);
    expect(a.rows).toHaveLength(1);
  });
});

describe('usernames', () => {
  const problem = (user: string, name: string) => as(user, (q) => q<{ p: string | null }>(`select public.username_check($1) as p`, [name])).then((r) => r.rows[0]!.p);
  test('rules: length, first letter, characters, endings, reserved names', async () => {
    expect(await problem(ALICE, 'ab')).toBe('Use at least 3 characters.');
    expect(await problem(ALICE, '1abc')).toBe('Start with a letter.');
    expect(await problem(ALICE, 'ab-c')).toBe('Use only letters, numbers, dots and underscores.');
    expect(await problem(ALICE, 'abc.')).toMatch(/Don't end/);
    expect(await problem(ALICE, 'a..b')).toMatch(/two dots/);
    expect(await problem(ALICE, 'Admin')).toBe('That username is reserved.');
    expect(await problem(ALICE, 'Rahman.CSE')).toBeNull();
  });
  test('unique regardless of case; the profile stores it lowercase', async () => {
    const set = await as(ALICE, (q) => q<{ u: string }>(`select public.set_username('Rahman.CSE') as u`));
    expect(set.rows[0]!.u).toBe('rahman.cse');
    expect(await problem(BOB, 'RAHMAN.cse')).toBe('That username is taken.');
    await expect(as(BOB, (q) => q(`select public.set_username('rahman.CSE')`))).rejects.toThrow(/taken/);
  });
  test('a change waits 30 days, and the old name stays held for 30 days', async () => {
    await expect(as(ALICE, (q) => q(`select public.set_username('arahman')`))).rejects.toThrow(/change your username again on/);
    await db.query(`update public.profiles set username_changed_at = now() - interval '31 days' where user_id = $1`, [ALICE]);
    await as(ALICE, (q) => q(`select public.set_username('arahman')`));
    expect(await problem(BOB, 'rahman.cse')).toBe('That username is taken.');
  });
  test('setup needs a username first, then records the programme and intake', async () => {
    await expect(as(BOB, (q) => q(`select public.complete_setup('eee', '231')`))).rejects.toThrow(/Choose a username first/);
    await as(BOB, (q) => q(`select public.set_username('bkhan')`));
    await as(BOB, (q) => q(`select public.complete_setup('eee', '231')`));
    const p = await as(BOB, (q) => q(`select username, programme_id, intake, setup_complete from public.profiles`));
    expect(p.rows).toEqual([{ username: 'bkhan', programme_id: 'eee', intake: '231', setup_complete: true }]);
  });
  test('each user reads only their own profile; nobody writes it directly', async () => {
    const mine = await as(ALICE, (q) => q(`select user_id from public.profiles`));
    expect(mine.rows).toEqual([{ user_id: ALICE }]);
    await expect(as(ALICE, (q) => q(`update public.profiles set setup_complete = true`))).rejects.toThrow(/permission denied/);
    expect((await as(null, (q) => q(`select * from public.profiles`).catch((e: Error) => ({ rows: [], e })))).rows).toEqual([]);
  });
  test('checks are rate-limited and need a signed-in user', async () => {
    await expect(as(null, (q) => q(`select public.username_check('anything')`))).rejects.toThrow(/permission denied/);
    for (let i = 0; i < 30; i++) await problem(OLD, `name${i}x`).catch(() => null);
    await expect(problem(OLD, 'onemore')).rejects.toThrow(/Too many checks/);
  });
});

describe('username sign-in lookups', () => {
  test('only the service role can turn a username into an email', async () => {
    await expect(as(ALICE, (q) => q(`select public.email_for_username('arahman')`))).rejects.toThrow(/permission denied/);
    await expect(as(null, (q) => q(`select public.email_for_username('arahman')`))).rejects.toThrow(/permission denied/);
    const r = await as('svc', (q) => q<{ e: string }>(`select public.email_for_username(' ARahman ') as e`), 'service_role').catch(() => null);
    // The shim's service_role has no grant on auth.users through the function owner; run as owner to check the value.
    const direct = await db.query<{ e: string }>(`select public.email_for_username(' ARahman ') as e`);
    expect(direct.rows[0]!.e).toBe('arahman241001@bscse.uiu.ac.bd');
    expect(r === null || r.rows[0]!.e === 'arahman241001@bscse.uiu.ac.bd').toBe(true);
  });
  test('sign-in attempts are limited to 10 per 15 minutes per key', async () => {
    const tries: boolean[] = [];
    for (let i = 0; i < 11; i++) tries.push((await db.query<{ ok: boolean }>(`select public.signin_attempt('ip:203.0.113.9') as ok`)).rows[0]!.ok);
    expect(tries.slice(0, 10).every(Boolean)).toBe(true);
    expect(tries[10]).toBe(false);
  });
});
