import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Feedback workflow (update 6) on the real SQL: follow-ups and reopening, assignment, internal notes. */

const OWNER = '00000000-0000-4000-8000-0000000000c1';
const ADMIN = '00000000-0000-4000-8000-0000000000c2';
const REP = '00000000-0000-4000-8000-0000000000c3';
const STUDENT = '00000000-0000-4000-8000-0000000000c4';
const OTHER = '00000000-0000-4000-8000-0000000000c5';
const STAFF = new Set([OWNER, ADMIN, REP]);

let pg: PGlite;
type Q = PGlite['query'];

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  for (const id of [OWNER, ADMIN, REP, STUDENT, OTHER]) {
    await pg.query(`insert into private.signup_allowlist (email) values ($1)`, [`${id.slice(-2)}@routine.test`]);
    await pg.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id.slice(-2)}@routine.test`]);
  }
  await pg.exec(`
    insert into public.staff (user_id, role) values ('${OWNER}', 'super_admin'), ('${ADMIN}', 'admin'), ('${REP}', 'rep');
    insert into public.staff_scopes values ('${ADMIN}', 'calendar', 'graduate'), ('${REP}', 'calendar', 'undergraduate');
  `);
});
afterAll(() => pg.close());

function as<T>(user: string, fn: (q: Q) => Promise<T>): Promise<T> {
  const claims = { sub: user, role: 'authenticated', app_metadata: {}, aal: STAFF.has(user) ? 'aal2' : 'aal1' };
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.query(`set local role authenticated`);
    return fn(tx.query.bind(tx) as Q);
  });
}
const status = async (id: string) => (await pg.query<{ status: string; reopened_count: number }>(`select status, reopened_count from public.feedback_reports where id = $1`, [id])).rows[0]!;

let report = '';

describe('assignment', () => {
  test('a handler assigns a report to an admin; not to a rep, and students and reps cannot assign', async () => {
    const r = await as(STUDENT, (q) => q<{ id: string }>(`insert into public.feedback_reports (type, message) values ('bug', 'TEST The room on Today is wrong.') returning id`));
    report = r.rows[0]!.id;
    await expect(as(OWNER, (q) => q(`update public.feedback_reports set assigned_to = $2 where id = $1`, [report, REP]))).rejects.toThrow(/only to admins/);
    await as(OWNER, (q) => q(`update public.feedback_reports set assigned_to = $2 where id = $1`, [report, ADMIN]));
    await expect(as(STUDENT, (q) => q(`update public.feedback_reports set assigned_to = $2 where id = $1`, [report, STUDENT]))).rejects.toThrow(/only the team can assign/);
    const byRep = await as(REP, (q) => q(`update public.feedback_reports set assigned_to = null where id = $1`, [report]));
    expect(byRep.affectedRows).toBe(0);
    const log = await pg.query<{ details: { to: string } }>(`select details from public.audit_log where action = 'feedback.assigned' and entity_id = $1`, [report]);
    expect(log.rows.map((x) => x.details.to)).toEqual(['c2@routine.test']);
  });
  test('the list of assignable people is admins only, and only handlers can read it', async () => {
    const r = await as(ADMIN, (q) => q<{ email: string }>(`select email from public.feedback_handlers()`));
    expect(r.rows.map((x) => x.email)).toEqual(['c1@routine.test', 'c2@routine.test']);
    await expect(as(STUDENT, (q) => q(`select * from public.feedback_handlers()`))).rejects.toThrow(/only the team/);
  });
});

describe('follow-ups and reopening', () => {
  test('the sender adds a message; it shows as theirs and does not count as a team reply', async () => {
    const s = await as(STUDENT, (q) => q<{ s: string }>(`select public.feedback_follow_up($1, 'TEST It happens on Sundays too.') as s`, [report]));
    expect(s.rows[0]!.s).toBe('new');
    const row = await pg.query<{ last_reply_at: string | null; last_student_at: string | null }>(`select last_reply_at, last_student_at from public.feedback_reports where id = $1`, [report]);
    expect(row.rows[0]!.last_reply_at).toBeNull();
    expect(row.rows[0]!.last_student_at).not.toBeNull();
    const replies = await as(STUDENT, (q) => q<{ from_student: boolean }>(`select from_student from public.feedback_replies where report_id = $1`, [report]));
    expect(replies.rows).toEqual([{ from_student: true }]);
  });
  test('someone else cannot follow up, and nobody can pose as the student or skip the function', async () => {
    await expect(as(OTHER, (q) => q(`select public.feedback_follow_up($1, 'TEST not mine')`, [report]))).rejects.toThrow(/No such report/);
    await expect(as(OWNER, (q) => q(`insert into public.feedback_replies (report_id, author_id, body, from_student) values ($1, $2, 'TEST fake', true)`, [report, OWNER]))).rejects.toThrow(/row-level security/);
    await expect(as(STUDENT, (q) => q(`update public.feedback_reports set status = 'resolved' where id = $1`, [report]))).rejects.toThrow(/only the team/);
  });
  test('a resolved report reopens on a follow-up: in progress when assigned; audited', async () => {
    await as(ADMIN, (q) => q(`update public.feedback_reports set status = 'resolved' where id = $1`, [report]));
    const s = await as(STUDENT, (q) => q<{ s: string }>(`select public.feedback_follow_up($1, 'TEST Still broken after the update.') as s`, [report]));
    expect(s.rows[0]!.s).toBe('in_progress');
    expect(await status(report)).toEqual({ status: 'in_progress', reopened_count: 1 });
    const log = await pg.query(`select 1 from public.audit_log where action = 'feedback.reopened' and entity_id = $1`, [report]);
    expect(log.rows).toHaveLength(1);
  });
  test('a report closed more than 30 days ago is not reopened', async () => {
    await as(ADMIN, (q) => q(`update public.feedback_reports set status = 'closed' where id = $1`, [report]));
    await pg.query(`alter table public.feedback_reports disable trigger feedback_reports_before_update`);
    await pg.query(`update public.feedback_reports set updated_at = now() - interval '31 days' where id = $1`, [report]);
    await pg.query(`alter table public.feedback_reports enable trigger feedback_reports_before_update`);
    await expect(as(STUDENT, (q) => q(`select public.feedback_follow_up($1, 'TEST again')`, [report]))).rejects.toThrow(/more than 30 days ago/);
    expect((await status(report)).status).toBe('closed');
  });
});

describe('internal notes', () => {
  test('handlers write and read notes; students and reps see none', async () => {
    await as(ADMIN, (q) => q(`insert into public.feedback_notes (report_id, body) values ($1, 'TEST Duplicate of the Sunday room bug.')`, [report]));
    const team = await as(OWNER, (q) => q<{ body: string }>(`select body from public.feedback_notes where report_id = $1`, [report]));
    expect(team.rows.map((x) => x.body)).toEqual(['TEST Duplicate of the Sunday room bug.']);
    expect((await as(STUDENT, (q) => q(`select * from public.feedback_notes`))).rows).toEqual([]);
    expect((await as(REP, (q) => q(`select * from public.feedback_notes`))).rows).toEqual([]);
    await expect(as(STUDENT, (q) => q(`insert into public.feedback_notes (report_id, body) values ($1, 'TEST sneaky')`, [report]))).rejects.toThrow(/row-level security/);
    await expect(as(ADMIN, (q) => q(`delete from public.feedback_notes`))).rejects.toThrow(/permission denied/);
  });
});
