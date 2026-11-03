import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/**
 * Applies every migration to an in-process Postgres with a Supabase-like `auth` shim,
 * then acts as different signed-in users to prove row-level isolation.
 */
const ALICE = '00000000-0000-4000-8000-00000000000a';
const BOB = '00000000-0000-4000-8000-00000000000b';
const REP = '00000000-0000-4000-8000-0000000000cc';
/** Staff powers need a second factor on the session (aal2), like Supabase MFA. */
const MFA = { aal: 'aal2' };

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}'), ('${REP}')`);
  // Accounts that finished setup (planner data can only be written after it).
  await db.exec(`update public.profiles set setup_complete = true where user_id in ('${ALICE}', '${BOB}', '${REP}')`);
  // REP is a rep for CSE section templates.
  await db.exec(`insert into public.staff (user_id, role) values ('${REP}', 'rep'); insert into public.staff_scopes values ('${REP}', 'subject', 'CSE')`);
});
afterAll(() => db.close());

/** Runs `fn` as a signed-in user (role authenticated + JWT claims), like PostgREST does. */
async function as<T>(user: string | null, fn: (q: PGlite['query']) => Promise<T>, extraClaims: Record<string, unknown> = {}): Promise<T> {
  const role = user ? 'authenticated' : 'anon';
  const claims = JSON.stringify(user ? { sub: user, role, app_metadata: {}, ...extraClaims } : { role });
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}

const push = (q: PGlite['query'], rows: object[]) =>
  q<{ tbl: string; id: string; data: unknown; deleted: boolean; updated_at: Date; rev: string }>(`select * from public.push_records($1::jsonb)`, [JSON.stringify(rows)]);

describe('records (sync) isolation', () => {
  test('a user only reads and writes their own rows', async () => {
    await as(ALICE, (q) => push(q, [{ tbl: 'courses', id: 'c1', data: { code: 'CSE 1111' }, updated_at: '2026-10-29T10:00:00Z' }]));
    await as(BOB, (q) => push(q, [{ tbl: 'courses', id: 'c1', data: { code: 'EEE 2101' }, updated_at: '2026-10-29T10:00:00Z' }]));

    const alice = await as(ALICE, (q) => q<{ user_id: string; data: { code: string } }>('select user_id, data from public.records'));
    expect(alice.rows).toEqual([{ user_id: ALICE, data: { code: 'CSE 1111' } }]);
    const bob = await as(BOB, (q) => q<{ data: { code: string } }>('select data from public.records'));
    expect(bob.rows.map((r) => r.data.code)).toEqual(['EEE 2101']);
  });

  test('cannot insert or update rows for someone else', async () => {
    await expect(
      as(BOB, (q) => q(`insert into public.records (user_id, tbl, id, data, updated_at) values ($1, 'tasks', 'x', '{}', now())`, [ALICE])),
    ).rejects.toThrow(/row-level security/);
    const updated = await as(BOB, (q) => q(`update public.records set data = '{"hacked":true}' where user_id = $1`, [ALICE]));
    expect(updated.affectedRows).toBe(0);
    // Moving your own row to another user is blocked by WITH CHECK.
    await expect(as(BOB, (q) => q(`update public.records set user_id = $1`, [ALICE]))).rejects.toThrow(/row-level security/);
  });

  test('anonymous visitors see nothing and cannot push', async () => {
    await expect(as(null, (q) => q('select * from public.records'))).rejects.toThrow(/permission denied/);
    await expect(as(null, (q) => push(q, []))).rejects.toThrow(/permission denied/);
  });

  test('newest edit wins; older pushes are ignored and the winner is returned', async () => {
    await as(ALICE, (q) => push(q, [{ tbl: 'tasks', id: 't1', data: { title: 'new' }, updated_at: '2026-10-29T12:00:00Z' }]));
    const res = await as(ALICE, (q) => push(q, [{ tbl: 'tasks', id: 't1', data: { title: 'old' }, updated_at: '2026-10-29T11:00:00Z' }]));
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.data).toEqual({ title: 'new' });
  });

  test('deletions become tombstones that other devices can pull', async () => {
    const before = await as(ALICE, (q) => q<{ rev: string }>(`select max(rev) as rev from public.records`));
    await as(ALICE, (q) => push(q, [{ tbl: 'courses', id: 'c1', deleted: true, data: { ignored: true }, updated_at: '2026-10-29T13:00:00Z' }]));
    const pulled = await as(ALICE, (q) => q<{ id: string; deleted: boolean; data: unknown }>(`select id, deleted, data from public.records where rev > $1`, [before.rows[0]!.rev]));
    expect(pulled.rows).toEqual([{ id: 'c1', deleted: true, data: null }]);
  });

  test('clocks far in the future are clamped', async () => {
    const res = await as(ALICE, (q) => push(q, [{ tbl: 'tasks', id: 'future', data: {}, updated_at: '2099-01-01T00:00:00Z' }]));
    expect(res.rows[0]!.updated_at.getTime()).toBeLessThan(Date.now() + 6 * 60_000);
  });

  test('an account that has not finished setup reads but cannot write planner data, nor get a feed link', async () => {
    const fresh = '00000000-0000-4000-8000-0000000000de';
    await db.query(`insert into auth.users (id) values ($1)`, [fresh]);
    await expect(as(fresh, (q) => push(q, [{ tbl: 'tasks', id: 'early', data: {}, updated_at: '2026-10-29T10:00:00Z' }]))).rejects.toThrow(/row-level security/);
    await expect(as(fresh, (q) => q(`select public.renew_calendar_feed()`))).rejects.toThrow(/Finish setting up your account first/);
    const mine = await as(fresh, (q) => q(`select id from public.records`));
    expect(mine.rows).toEqual([]);
    await db.query(`delete from auth.users where id = $1`, [fresh]);
  });

  test('rejects unknown tables', async () => {
    await expect(as(ALICE, (q) => push(q, [{ tbl: 'auth', id: 'x', data: {}, updated_at: '2026-10-29T10:00:00Z' }]))).rejects.toThrow(/check constraint/);
  });

  test('deleting an account removes all of its rows', async () => {
    const tmp = '00000000-0000-4000-8000-0000000000dd';
    await db.query(`insert into auth.users (id) values ($1)`, [tmp]);
    await db.query(`update public.profiles set setup_complete = true where user_id in ($1)`, [tmp]);
    await as(tmp, (q) => push(q, [{ tbl: 'tasks', id: 'a', data: {}, updated_at: '2026-10-29T10:00:00Z' }]));
    await db.query(`delete from auth.users where id = $1`, [tmp]);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.records where user_id = $1`, [tmp]);
    expect(left.rows[0]!.n).toBe(0);
  });
});

describe('section templates', () => {
  const sessions = JSON.stringify([{ days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '301' }]);
  let id = '';

  test('a signed-in student publishes; everyone (even signed out) can read it, without the publisher id', async () => {
    const r = await as(ALICE, (q) =>
      q<{ id: string }>(
        `insert into public.section_templates (trimester_id, course_code, section, kind, title, sessions) values ('uiu-263', 'CSE 1111', 'A', 'theory', 'SPL', $1) returning id`,
        [sessions],
      ),
    );
    id = r.rows[0]!.id;
    const anon = await as(null, (q) => q<{ course_code: string }>(`select course_code, verified, report_count from public.section_templates`));
    expect(anon.rows).toEqual([{ course_code: 'CSE 1111', verified: false, report_count: 0 }]);
    await expect(as(BOB, (q) => q(`select created_by from public.section_templates`))).rejects.toThrow(/permission denied/);
  });

  test('anonymous visitors cannot publish; nobody can publish as verified or as someone else', async () => {
    await expect(as(null, (q) => q(`insert into public.section_templates (trimester_id, course_code, section, kind, title, sessions) values ('uiu-263', 'X 1', 'B', 'lab', 'x', $1)`, [sessions]))).rejects.toThrow(/permission denied/);
    await expect(
      as(BOB, (q) => q(`insert into public.section_templates (trimester_id, course_code, section, kind, title, sessions, verified) values ('uiu-263', 'CSE 2213', 'A', 'theory', 'x', $1, true)`, [sessions])),
    ).rejects.toThrow(/permission denied/);
  });

  test('only the publisher (or a rep) can edit; others are silently filtered', async () => {
    const r = await as(BOB, (q) => q(`update public.section_templates set title = 'vandalised' where id = $1`, [id]));
    expect(r.affectedRows).toBe(0);
    await as(ALICE, (q) => q(`update public.section_templates set title = 'Structured Programming Language' where id = $1`, [id]));
  });

  test('only staff for the subject can verify, and only with 2FA; a later content edit by the publisher clears it', async () => {
    await expect(as(ALICE, (q) => q(`update public.section_templates set verified = true where id = $1`, [id]))).rejects.toThrow(/only staff for this subject/);
    // Without a second factor on this session the rep has no staff powers: the row is filtered out.
    const noMfa = await as(REP, (q) => q(`update public.section_templates set verified = true where id = $1`, [id]));
    expect(noMfa.affectedRows).toBe(0);
    await as(REP, (q) => q(`update public.section_templates set verified = true where id = $1`, [id]), MFA);
    const v = await db.query<{ verified: boolean }>(`select verified from public.section_templates where id = $1`, [id]);
    expect(v.rows[0]!.verified).toBe(true);
    await as(ALICE, (q) => q(`update public.section_templates set sessions = $2 where id = $1`, [id, JSON.stringify([{ days: ['SUN'], start: '08:30', end: '09:50' }])]));
    const after = await db.query<{ verified: boolean }>(`select verified from public.section_templates where id = $1`, [id]);
    expect(after.rows[0]!.verified).toBe(false);
  });

  test('user_metadata (user-editable) cannot grant rep powers', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: ALICE, role: 'authenticated', user_metadata: { role: 'admin' } })]);
        await tx.query('set local role authenticated');
        await tx.query(`update public.section_templates set verified = true where id = $1`, [id]);
      }),
    ).rejects.toThrow(/only staff for this subject/);
  });

  test('the old app_metadata role grants nothing any more', async () => {
    await expect(as(ALICE, (q) => q(`update public.section_templates set verified = true where id = $1`, [id]), { ...MFA, app_metadata: { role: 'admin' } })).rejects.toThrow(
      /only staff for this subject/,
    );
  });

  test('staff act only in their own subject', async () => {
    await as(ALICE, (q) =>
      q(`insert into public.section_templates (trimester_id, course_code, section, kind, title, sessions) values ('uiu-263', 'EEE 2101', 'A', 'theory', 'Circuits', $1)`, [
        JSON.stringify([{ days: ['SAT'], start: '08:30', end: '09:50' }]),
      ]),
    );
    const eee = await db.query<{ id: string }>(`select id from public.section_templates where course_code = 'EEE 2101'`);
    const verify = await as(REP, (q) => q(`update public.section_templates set verified = true where id = $1`, [eee.rows[0]!.id]), MFA);
    expect(verify.affectedRows).toBe(0);
    const del = await as(REP, (q) => q(`delete from public.section_templates where id = $1`, [eee.rows[0]!.id]), MFA);
    expect(del.affectedRows).toBe(0);
  });

  test('reports: one per user, counted on the template, private to the reporter', async () => {
    await as(BOB, (q) => q(`insert into public.template_reports (template_id, reason) values ($1, 'Room is 302')`, [id]));
    await expect(as(BOB, (q) => q(`insert into public.template_reports (template_id) values ($1)`, [id]))).rejects.toThrow(/duplicate key/);
    await as(REP, (q) => q(`insert into public.template_reports (template_id) values ($1)`, [id]));
    const t = await as(null, (q) => q<{ report_count: number }>(`select report_count from public.section_templates where id = $1`, [id]));
    expect(t.rows[0]!.report_count).toBe(2);
    const aliceSees = await as(ALICE, (q) => q(`select * from public.template_reports`));
    expect(aliceSees.rows).toHaveLength(0);
    await as(BOB, (q) => q(`delete from public.template_reports where template_id = $1`, [id]));
    const t2 = await db.query<{ report_count: number }>(`select report_count from public.section_templates where id = $1`, [id]);
    expect(t2.rows[0]!.report_count).toBe(1);
    // Nobody can set the count directly.
    await expect(as(ALICE, (q) => q(`update public.section_templates set report_count = 0 where id = $1`, [id]))).rejects.toThrow(/permission denied/);
  });

  test('a publisher cannot delete a verified template; deleting their account keeps the template but drops the link', async () => {
    await as(REP, (q) => q(`update public.section_templates set verified = true where id = $1`, [id]), MFA);
    const r = await as(ALICE, (q) => q(`delete from public.section_templates where id = $1`, [id]));
    expect(r.affectedRows).toBe(0);
    await db.query(`delete from auth.users where id = $1`, [ALICE]);
    const t = await db.query<{ created_by: string | null }>(`select created_by from public.section_templates where id = $1`, [id]);
    expect(t.rows[0]!.created_by).toBeNull();
  });
});

describe('calendar feed links', () => {
  test('each student sees and replaces only their own secret link; anonymous callers see none', async () => {
    // Fresh users: earlier tests delete accounts.
    const [ALICE, BOB] = ['00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2'];
    await db.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}')`);
    await db.exec(`update public.profiles set setup_complete = true where user_id in ('${ALICE}', '${BOB}')`);
    const renew = (u: string) => as(u, (q) => q<{ token: string }>(`select public.renew_calendar_feed() as token`)).then((r) => r.rows[0]!.token);
    const a = await renew(ALICE);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    // Replacing gives a new token in the same row.
    const a2 = await renew(ALICE);
    expect(a2).not.toBe(a);
    expect((await as(ALICE, (q) => q<{ token: string }>(`select token from public.calendar_feeds`))).rows).toEqual([{ token: a2 }]);
    await renew(BOB);
    expect((await as(BOB, (q) => q(`select * from public.calendar_feeds`))).rows).toHaveLength(1);
    expect((await as(BOB, (q) => q(`delete from public.calendar_feeds where user_id = '${ALICE}'`))).affectedRows).toBe(0);
    // Nobody picks their own token, or writes another student's row.
    await expect(as(BOB, (q) => q(`insert into public.calendar_feeds (user_id, token) values ('${BOB}', '${'0'.repeat(64)}')`))).rejects.toThrow(/permission denied/);
    await expect(as(BOB, (q) => q(`update public.calendar_feeds set token = '${'0'.repeat(64)}'`))).rejects.toThrow(/permission denied/);
    await expect(as(null, (q) => q(`select public.renew_calendar_feed()`))).rejects.toThrow(/permission denied/);
    await expect(as(null, (q) => q(`select * from public.calendar_feeds`))).rejects.toThrow(/permission denied/);
    expect((await as(ALICE, (q) => q(`delete from public.calendar_feeds`))).affectedRows).toBe(1);
  });
});
