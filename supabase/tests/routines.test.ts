import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Exam routines and the offered-section import on the real SQL. */
const UG_ADMIN = '00000000-0000-4000-8000-000000000101';
const UG_REP = '00000000-0000-4000-8000-000000000102';
const GRAD_ADMIN = '00000000-0000-4000-8000-000000000103';
const CAT_ADMIN = '00000000-0000-4000-8000-000000000104';
const STUDENT = '00000000-0000-4000-8000-000000000105';
const ROWS = JSON.stringify([{ code: 'CSE 3421', section: 'A', date: '2026-12-06', start: '09:00', end: '11:00', room: '330' }]);
const SECTIONS = JSON.stringify([{ code: 'CSE 3421', section: 'A', title: 'Software Engineering', kind: 'theory', teacher: 'TEST', sessions: [{ days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }] }]);

let db: PGlite;
beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  const staff = [UG_ADMIN, UG_REP, GRAD_ADMIN, CAT_ADMIN];
  for (const id of staff) {
    await db.query(`insert into private.signup_allowlist (email) values ($1)`, [`${id.slice(-3)}@example.com`]);
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id.slice(-3)}@example.com`]);
  }
  await db.query(`insert into auth.users (id, email) values ($1, 'student241005@bscse.uiu.ac.bd')`, [STUDENT]);
  await db.query(`insert into public.staff (user_id, role) values ($1, 'admin'), ($2, 'rep'), ($3, 'admin'), ($4, 'admin')`, staff);
  await db.query(
    `insert into public.staff_scopes (user_id, kind, scope) values ($1, 'calendar', 'undergraduate'), ($2, 'calendar', 'undergraduate'), ($3, 'calendar', 'graduate'), ($4, 'area', 'catalog')`,
    staff,
  );
});
afterAll(() => db.close());

function as<T>(user: string, fn: (q: PGlite['query']) => Promise<T>): Promise<T> {
  const claims = { sub: user, role: 'authenticated', aal: user === STUDENT ? 'aal1' : 'aal2' };
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.query(`set local role authenticated`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}

describe('exam routines', () => {
  test('series staff draft; students see nothing until an admin of that series publishes', async () => {
    await as(UG_REP, (q) => q(`insert into public.exam_routines (trimester_id, exam, rows) values ('uiu-263', 'mid', $1)`, [ROWS]));
    await expect(as(GRAD_ADMIN, (q) => q(`insert into public.exam_routines (trimester_id, exam, rows) values ('uiu-263', 'final', $1)`, [ROWS]))).rejects.toThrow(/row-level security/);
    expect((await as(STUDENT, (q) => q(`select 1 from public.exam_routines`))).rows).toEqual([]);
    await expect(as(UG_REP, (q) => q(`update public.exam_routines set status = 'published' where trimester_id = 'uiu-263'`))).rejects.toThrow(/Only an admin/);
    await as(UG_ADMIN, (q) => q(`update public.exam_routines set status = 'published' where trimester_id = 'uiu-263'`));
    const seen = await as(STUDENT, (q) => q<{ rows: unknown[] }>(`select rows from public.exam_routines`));
    expect(seen.rows[0]!.rows).toHaveLength(1);
  });
  test('a rep can’t change a published routine; the audit log has every step', async () => {
    await expect(as(UG_REP, (q) => q(`update public.exam_routines set rows = '[]' where trimester_id = 'uiu-263'`))).rejects.toThrow(/Only an admin/);
    const log = await db.query<{ action: string }>(`select action from public.audit_log where entity = 'exam_routine' order by id`);
    expect(log.rows.map((r) => r.action)).toEqual(['exams.draft', 'exams.published']);
  });
});

describe('offered sections', () => {
  test('a catalog admin imports them as verified templates; re-importing replaces; others are refused', async () => {
    await expect(as(UG_ADMIN, (q) => q(`select public.offered_sections_import('uiu-271', $1)`, [SECTIONS]))).rejects.toThrow(/Only a programmes-and-courses admin/);
    await expect(as(STUDENT, (q) => q(`select public.offered_sections_import('uiu-271', $1)`, [SECTIONS]))).rejects.toThrow(/Only a programmes-and-courses admin/);
    const n = await as(CAT_ADMIN, (q) => q<{ n: number }>(`select public.offered_sections_import('uiu-271', $1) as n`, [SECTIONS]));
    expect(n.rows[0]!.n).toBe(1);
    await as(CAT_ADMIN, (q) => q(`select public.offered_sections_import('uiu-271', $1)`, [SECTIONS.replace('TEST', 'TEST 2')]));
    const t = await as(STUDENT, (q) => q<{ teacher: string; verified: boolean }>(`select teacher, verified from public.section_templates where trimester_id = 'uiu-271'`));
    expect(t.rows).toEqual([{ teacher: 'TEST 2', verified: true }]);
    await expect(as(CAT_ADMIN, (q) => q(`select public.offered_sections_import('next term', $1)`, [SECTIONS]))).rejects.toThrow(/trimester id/);
  });
});
