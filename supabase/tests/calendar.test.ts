import 'fake-indexeddb/auto';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RoutineDB } from '../../src/db/db';
import { latestCalendar, saveAssessment, saveCourse, seed } from '../../src/db/repo';
import { calendarUpdate } from '../../src/engine/calendarDiff';
import { CAL, course } from '../../src/engine/test-helpers';
import type { CalendarRule } from '../../src/engine/types';
import { contentOf, refreshCalendar, rowToCalendar, type CalendarRow, type CalendarSource } from '../../src/sync/calendars';

const ADMIN = '00000000-0000-4000-8000-0000000000ad';
const REP = '00000000-0000-4000-8000-0000000000ed';
const OTHER_REP = '00000000-0000-4000-8000-0000000000ee';
const STUDENT = '00000000-0000-4000-8000-00000000005d';
const ROLES: Record<string, string | undefined> = { [ADMIN]: 'admin', [REP]: 'editor', [OTHER_REP]: 'editor' };

let pg: PGlite;
type Q = PGlite['query'];

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  for (const [id, email] of [
    [ADMIN, 'owner@example.com'],
    [REP, 'rep@example.com'],
    [OTHER_REP, 'rep2@example.com'],
    [STUDENT, 'student@example.com'],
  ]) {
    await pg.query(`insert into auth.users (id, email, raw_app_meta_data) values ($1, $2, $3)`, [id, email, JSON.stringify(ROLES[id!] ? { role: ROLES[id!] } : {})]);
  }
});
afterAll(() => pg.close());

/** Acts as a user; the role claim comes from app_metadata like a real Supabase JWT. */
function as<T>(user: string | null, fn: (q: Q) => Promise<T>, roleOverride?: string): Promise<T> {
  const role = user ? 'authenticated' : 'anon';
  const appRole = roleOverride ?? (user ? ROLES[user] : undefined);
  const claims = user ? { sub: user, role, app_metadata: appRole ? { role: appRole } : {} } : { role };
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as Q);
  });
}

/** The bundled calendar is the latest version the migrations publish; revisions in these tests come after it. */
const B = CAL.version;
const published = (q: Q) => q<CalendarRow>(`select * from public.calendar_versions where trimester_id = 'uiu-263' and status = 'published' order by version desc limit 1`);

/** What the app's Supabase source does, against SQL, as a signed-out student. */
const sqlSource: CalendarSource = {
  latestPublished: async (t) => {
    const r = await as(null, (q) => q<CalendarRow>(`select * from public.calendar_versions where trimester_id = $1 and status = 'published' order by version desc limit 1`, [t]));
    return r.rows[0] ? rowToCalendar(r.rows[0]) : null;
  },
};

describe('roles and the publish workflow', () => {
  let draftId = '';

  test('the bundled calendar is the latest published version and readable by everyone', async () => {
    const r = await as(null, published);
    expect(r.rows[0]).toMatchObject({ version: B, status: 'published' });
    expect(r.rows[0]!.content.rules).toHaveLength(12);
  });

  test('students cannot draft; editors can, starting from the latest version', async () => {
    const v1 = (await as(null, published)).rows[0]!;
    await expect(
      as(STUDENT, (q) => q(`insert into public.calendar_versions (trimester_id, content) values ('uiu-263', $1)`, [JSON.stringify(v1.content)])),
    ).rejects.toThrow(/row-level security/);

    // The rep revises Fall 2026: Shab-e-Barat moves a day earlier (moon sighting) and is still tentative.
    const rules = v1.content.rules.map((r: CalendarRule) => (r.id === 'h-2027-01-24' ? { ...r, start: '2027-01-23' } : r));
    rules.push({ id: 'h-2026-11-10', type: 'HOLIDAY', title: 'Special holiday', start: '2026-11-10' });
    const r = await as(REP, (q) =>
      q<{ id: string; status: string }>(
        `insert into public.calendar_versions (trimester_id, based_on, content, note) values ('uiu-263', $2, $1, 'Revised 03.11.26') returning id, status`,
        [JSON.stringify({ ...v1.content, rules }), B],
      ),
    );
    draftId = r.rows[0]!.id;
    expect(r.rows[0]!.status).toBe('draft');
  });

  test('drafts are hidden from students and signed-out visitors', async () => {
    expect((await as(STUDENT, (q) => q(`select id from public.calendar_versions where id = $1`, [draftId]))).rows).toHaveLength(0);
    expect((await as(null, (q) => q(`select id from public.calendar_versions where id = $1`, [draftId]))).rows).toHaveLength(0);
    expect((await as(OTHER_REP, (q) => q(`select id from public.calendar_versions where id = $1`, [draftId]))).rows).toHaveLength(1);
  });

  test('another editor cannot change this draft; its author can submit it', async () => {
    const r = await as(OTHER_REP, (q) => q(`update public.calendar_versions set note = 'hijack' where id = $1`, [draftId]));
    expect(r.affectedRows).toBe(0);
    await as(REP, (q) => q(`update public.calendar_versions set status = 'submitted' where id = $1`, [draftId]));
    const row = await as(REP, (q) => q<CalendarRow>(`select * from public.calendar_versions where id = $1`, [draftId]));
    expect(row.rows[0]!.status).toBe('submitted');
    expect(row.rows[0]!.submitted_at).not.toBeNull();
  });

  test('editors cannot publish; a forged user_metadata role does not help', async () => {
    await expect(as(REP, (q) => q(`update public.calendar_versions set status = 'published' where id = $1`, [draftId]))).rejects.toThrow(/only the admin/);
    await expect(
      pg.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: REP, role: 'authenticated', user_metadata: { role: 'admin' }, app_metadata: { role: 'editor' } })]);
        await tx.query('set local role authenticated');
        await tx.query(`update public.calendar_versions set status = 'published' where id = $1`, [draftId]);
      }),
    ).rejects.toThrow(/only the admin/);
  });

  test('the admin approves: it becomes the next version and is immutable', async () => {
    await as(ADMIN, (q) => q(`update public.calendar_versions set status = 'published', review_note = 'Approved' where id = $1`, [draftId]));
    const v = (await as(null, published)).rows[0]!;
    expect(v).toMatchObject({ id: draftId, version: B + 1, status: 'published' });
    expect(v.published_at).not.toBeNull();
    // Published rows are filtered out of every update (RLS), and the workflow trigger refuses them too.
    const upd = await as(ADMIN, (q) => q(`update public.calendar_versions set note = 'edit' where id = $1`, [draftId]));
    expect(upd.affectedRows).toBe(0);
    await expect(pg.query(`update public.calendar_versions set note = 'edit' where id = $1`, [draftId])).rejects.toThrow(/cannot be changed/);
    const del = await as(ADMIN, (q) => q(`delete from public.calendar_versions where id = $1`, [draftId]));
    expect(del.affectedRows).toBe(0);
  });

  test('every step is in the audit log, readable by staff only', async () => {
    const log = await as(ADMIN, (q) => q<{ action: string; actor: string | null }>(`select action, actor from public.audit_log where entity_id = $1 order by id`, [draftId]));
    expect(log.rows.map((r) => r.action)).toEqual(['draft.created', 'status.submitted', 'status.published']);
    expect(log.rows.map((r) => r.actor)).toEqual([REP, REP, ADMIN]);
    await expect(as(STUDENT, (q) => q(`select * from public.audit_log`))).resolves.toMatchObject({ rows: [] });
    await expect(as(REP, (q) => q(`insert into public.audit_log (action, entity) values ('fake', 'x')`))).rejects.toThrow(/permission denied/);
  });

  test('rejected drafts go back to draft when edited', async () => {
    const v2 = (await as(null, published)).rows[0]!;
    const id = (await as(REP, (q) => q<{ id: string }>(`insert into public.calendar_versions (trimester_id, based_on, content) values ('uiu-263', $2, $1) returning id`, [JSON.stringify(v2.content), B + 1]))).rows[0]!.id;
    await as(REP, (q) => q(`update public.calendar_versions set status = 'submitted' where id = $1`, [id]));
    await as(ADMIN, (q) => q(`update public.calendar_versions set status = 'rejected', review_note = 'Wrong date' where id = $1`, [id]));
    await as(REP, (q) => q(`update public.calendar_versions set content = $2 where id = $1`, [id, JSON.stringify({ ...v2.content, classesEnd: '2027-01-21' })]));
    const r = await as(REP, (q) => q<CalendarRow>(`select status from public.calendar_versions where id = $1`, [id]));
    expect(r.rows[0]!.status).toBe('draft');
  });

  test('only the admin manages roles; changes are audited', async () => {
    await expect(as(REP, (q) => q(`select public.set_user_role('student@example.com', 'editor')`))).rejects.toThrow(/only the admin/);
    await expect(as(null, (q) => q(`select public.set_user_role('student@example.com', 'editor')`))).rejects.toThrow(/permission denied/);
    await as(ADMIN, (q) => q(`select public.set_user_role('Student@Example.com', 'editor')`));
    const u = await pg.query<{ raw_app_meta_data: { role?: string } }>(`select raw_app_meta_data from auth.users where id = $1`, [STUDENT]);
    expect(u.rows[0]!.raw_app_meta_data.role).toBe('editor');
    const staff = await as(ADMIN, (q) => q<{ email: string; role: string }>(`select * from public.list_staff()`));
    expect(staff.rows.map((s) => s.email)).toContain('student@example.com');
    await as(ADMIN, (q) => q(`select public.set_user_role('student@example.com', null)`));
    await expect(as(ADMIN, (q) => q(`select public.set_user_role('owner@example.com', 'editor')`))).rejects.toThrow(/own admin role/);
    await expect(as(REP, (q) => q(`select * from public.list_staff()`))).rejects.toThrow(/only the admin/);
    const log = await as(ADMIN, (q) => q<{ action: string }>(`select action from public.audit_log where entity = 'user'`));
    expect(log.rows).toHaveLength(2);
  });

  test('official PDFs: staff upload, students cannot', async () => {
    await as(REP, (q) => q(`insert into storage.objects (bucket_id, name) values ('calendar-pdfs', 'uiu-263/v2.pdf')`));
    await expect(as(STUDENT, (q) => q(`insert into storage.objects (bucket_id, name) values ('calendar-pdfs', 'evil.pdf')`))).rejects.toThrow(/row-level security/);
  });
});

describe('done when: a rep drafts, the admin approves, students see the change notice', () => {
  test('a student device on the bundled version picks up the next one and learns what changed for them', async () => {
    const phone = new RoutineDB(`student-${Math.random()}`);
    await seed(phone);
    await saveCourse(phone, course({ id: 'cse', code: 'CSE 1111', days: ['SAT', 'TUE'] }));
    await saveAssessment(phone, { id: 'ct', courseId: 'cse', type: 'ct', date: '2026-11-10', history: [], createdAt: '', updatedAt: '' });
    const before = (await latestCalendar(phone, 'uiu-263'))!;
    expect(before.version).toBe(B);

    const got = await refreshCalendar(phone, sqlSource, 'uiu-263');
    expect(got?.version).toBe(B + 1);
    const after = (await latestCalendar(phone, 'uiu-263'))!;
    expect(after.version).toBe(B + 1);
    expect(await refreshCalendar(phone, sqlSource, 'uiu-263')).toBeNull(); // nothing new the second time

    const update = calendarUpdate(before, after, await phone.courses.toArray(), await phone.assessments.toArray());
    expect(update.changes.map((c) => c.text)).toEqual(
      expect.arrayContaining(['Holiday: Special holiday, Tue, 10 Nov', 'Holiday: Shab-e-Barat, Sun, 24 Jan (tentative) → Holiday: Shab-e-Barat, Sat, 23 Jan (tentative)']),
    );
    expect(update.classes).toEqual([{ courseId: 'cse', added: [], removed: ['2026-11-10'] }]);
    expect(update.newConflicts.map((c) => c.message)).toEqual(['Your CT for CSE 1111 is now on a holiday (Special holiday).']);
    // Round trip of content keeps the engine's shape.
    expect(contentOf(after).rules).toEqual(after.rules);
  });
});
