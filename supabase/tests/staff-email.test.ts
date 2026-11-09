import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Staff email: who may send to whom, who receives it, limits and the audit log. TEST DATA ONLY. */
const OWNER = '00000000-0000-4000-8000-0000000000f1';
const ADMIN = '00000000-0000-4000-8000-0000000000f2';
const REP = '00000000-0000-4000-8000-0000000000f3';
const CSE = '00000000-0000-4000-8000-0000000000f4';
const EEE = '00000000-0000-4000-8000-0000000000f5';
const OUT = '00000000-0000-4000-8000-0000000000f6';
const OLD_REP = '00000000-0000-4000-8000-0000000000f7';

let db: PGlite;

async function as<T>(user: string | null, aal: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.exec(`begin; set local role ${user ? 'authenticated' : 'anon'};`);
  await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(user ? { sub: user, aal, role: 'authenticated' } : { role: 'anon' })]);
  try {
    const r = await db.query<T>(sql, params);
    await db.exec('commit');
    return r.rows;
  } catch (e) {
    await db.exec('rollback');
    throw e;
  }
}
const preview = async (user: string, roles: string[], programme = '', intake = '') =>
  (await as<{ n: number }>(user, 'aal2', `select public.email_preview($1::text[], $2, $3) n`, [roles, programme, intake]))[0]!.n;
const create = (user: string, roles: string[]) => as<{ id: string }>(user, 'aal2', `select public.email_create($1::text[], '', '', 'Hello all', 'A message') id`, [roles]);

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into private.signup_allowlist (email) select unnest($1::text[])`, [['owner@example.com', 'admin@example.com', 'rep@example.com', 'oldrep@example.com']]);
  await db.query(
    `insert into auth.users (id, email) values ($1, 'owner@example.com'), ($2, 'admin@example.com'), ($3, 'rep@example.com'),
       ($4, 'cone263001@bscse.uiu.ac.bd'), ($5, 'eone233003@bseee.uiu.ac.bd'), ($6, 'out263002@bscse.uiu.ac.bd'), ($7, 'oldrep@example.com')`,
    [OWNER, ADMIN, REP, CSE, EEE, OUT, OLD_REP],
  );
  await db.query(`update public.profiles set programme_id = 'cse', intake = '263' where user_id = any($1::uuid[])`, [[CSE, OUT]]);
  await db.query(`update public.profiles set programme_id = 'eee', intake = '233' where user_id = $1`, [EEE]);
  await db.query(`insert into public.staff (user_id, role, expires_at) values ($1, 'super_admin', null), ($2, 'admin', null), ($3, 'rep', null), ($4, 'rep', now() - interval '1 day')`, [OWNER, ADMIN, REP, OLD_REP]);
  await as(OUT, 'aal1', `insert into public.email_opt_outs (user_id) values ($1)`, [OUT]);
});
afterAll(() => db.close());

describe('staff email', () => {
  test('nobody can send above their rank', async () => {
    await expect(preview(ADMIN, ['super_admin'])).rejects.toThrow(/your rank or below/);
    await expect(preview(REP, ['admin'])).rejects.toThrow(/your rank or below/);
    await expect(create(REP, ['student', 'admin'])).rejects.toThrow(/your rank or below/);
  });

  test('same rank and below are allowed, and the sender is left out', async () => {
    expect(await preview(OWNER, ['super_admin'])).toBe(0);
    expect(await preview(ADMIN, ['admin', 'rep'])).toBe(1);
    expect(await preview(OWNER, ['admin', 'rep'])).toBe(2);
    expect(await preview(REP, ['rep'])).toBe(0);
  });

  test('students who opted out are skipped; programme and intake narrow it; expired staff are not reached', async () => {
    expect(await preview(ADMIN, ['student'])).toBe(2);
    expect(await preview(ADMIN, ['student'], 'cse')).toBe(1);
    expect(await preview(ADMIN, ['student'], '', '233')).toBe(1);
  });

  test('needs staff with two-step sign-in', async () => {
    await expect(as(ADMIN, 'aal1', `select public.email_preview(array['student'], '', '')`)).rejects.toThrow(/two-step/);
    await expect(as(CSE, 'aal2', `select public.email_create(array['student'], '', '', 'Hello all', 'A message')`)).rejects.toThrow(/two-step/);
  });

  test('a send is logged, and only the service role can list recipients', async () => {
    const [row] = await create(ADMIN, ['student']);
    const logged = await db.query<{ n: number }>(`select count(*)::int n from public.audit_log where action = 'email.sent' and entity_id = $1`, [row!.id]);
    expect(logged.rows[0]!.n).toBe(1);
    await expect(as(ADMIN, 'aal2', `select * from public.email_recipients($1)`, [row!.id])).rejects.toThrow(/permission denied/);
    await expect(as(ADMIN, 'aal2', `select * from public.email_campaigns`)).rejects.toThrow(/permission denied/);
    const list = await db.query<{ email: string }>(`select * from public.email_recipients($1)`, [row!.id]);
    expect(list.rows.map((r) => r.email).sort()).toEqual(['cone263001@bscse.uiu.ac.bd', 'eone233003@bseee.uiu.ac.bd']);
  });

  test('reps only see their own sends', async () => {
    await create(REP, ['student']);
    const rep = await as<{ sender_email: string }>(REP, 'aal2', `select * from public.email_history()`);
    expect(rep.map((r) => r.sender_email)).toEqual(['rep@example.com']);
    expect((await as(ADMIN, 'aal2', `select * from public.email_history()`)).length).toBe(2);
  });

  test('the daily limit stops further sends', async () => {
    await create(REP, ['student']);
    await create(REP, ['student']);
    await expect(create(REP, ['student'])).rejects.toThrow(/today's limit/);
  });

  test('students manage only their own opt-out', async () => {
    await as(CSE, 'aal1', `insert into public.email_opt_outs (user_id) values ($1)`, [CSE]);
    await expect(as(CSE, 'aal1', `insert into public.email_opt_outs (user_id) values ($1)`, [EEE])).rejects.toThrow(/row-level security/);
    await as(CSE, 'aal1', `delete from public.email_opt_outs where user_id = $1`, [CSE]);
  });
});
