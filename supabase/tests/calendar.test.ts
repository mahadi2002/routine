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
const GRAD_ADMIN = '00000000-0000-4000-8000-0000000000a9';
const STUDENT = '00000000-0000-4000-8000-00000000005d';
/** Staff in these tests: ADMIN is the super admin; the reps work on the undergraduate calendar. */
const STAFF = new Set([ADMIN, REP, OTHER_REP, GRAD_ADMIN]);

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
    [GRAD_ADMIN, 'grad-admin@example.com'],
    [STUDENT, 'student@example.com'],
  ]) {
    // Staff accounts outside UIU are allowed one by one by the super admin; these test accounts are too.
    await pg.query(`insert into private.signup_allowlist (email) values ($1)`, [email]);
    await pg.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
  }
  await pg.exec(`
    insert into public.staff (user_id, role) values ('${ADMIN}', 'super_admin'), ('${REP}', 'rep'), ('${OTHER_REP}', 'rep'), ('${GRAD_ADMIN}', 'admin');
    insert into public.staff_scopes values ('${REP}', 'calendar', 'undergraduate'), ('${OTHER_REP}', 'calendar', 'undergraduate'), ('${GRAD_ADMIN}', 'calendar', 'graduate');
  `);
});
afterAll(() => pg.close());

/** Acts as a user. Staff sign in with a second factor (aal2) unless `aal` says otherwise. */
function as<T>(user: string | null, fn: (q: Q) => Promise<T>, aal?: 'aal1' | 'aal2'): Promise<T> {
  const role = user ? 'authenticated' : 'anon';
  const claims = user ? { sub: user, role, app_metadata: {}, aal: aal ?? (STAFF.has(user) ? 'aal2' : 'aal1') } : { role };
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

  test('the graduate and B.Pharm calendars are seeded as their bundled files', async () => {
    for (const id of ['uiu-263-graduate', 'uiu-263-pharmacy']) {
      const file = JSON.parse(readFileSync(`data/calendars/${id}.json`, 'utf8'));
      const r = await as(null, (q) => q<CalendarRow>(`select * from public.calendar_versions where trimester_id = $1 and status = 'published' order by version desc`, [id]));
      // B.Pharm's version 2 corrects Durga Puja; version 1 stays published underneath it.
      expect(r.rows).toHaveLength(file.version.version);
      expect(r.rows[0]).toMatchObject({ version: file.version.version });
      expect(r.rows[0]!.content).toMatchObject({ classesStart: file.version.classesStart, classesEnd: file.version.classesEnd, rules: file.version.rules });
    }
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

  test('reps cannot publish; forged metadata roles do not help', async () => {
    await expect(as(REP, (q) => q(`update public.calendar_versions set status = 'published' where id = $1`, [draftId]))).rejects.toThrow(/only an admin of this calendar/);
    const forged = await pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: STUDENT, role: 'authenticated', aal: 'aal2', user_metadata: { role: 'admin' }, app_metadata: { role: 'admin' } }),
      ]);
      await tx.query('set local role authenticated');
      return tx.query(`update public.calendar_versions set status = 'published' where id = $1`, [draftId]);
    });
    expect(forged.affectedRows).toBe(0);
  });

  test('an admin of another calendar series cannot see or publish this one', async () => {
    expect((await as(GRAD_ADMIN, (q) => q(`select id from public.calendar_versions where id = $1`, [draftId]))).rows).toHaveLength(0);
    const r = await as(GRAD_ADMIN, (q) => q(`update public.calendar_versions set status = 'published' where id = $1`, [draftId]));
    expect(r.affectedRows).toBe(0);
  });

  test('without a second factor the super admin has no staff powers', async () => {
    const r = await as(ADMIN, (q) => q(`update public.calendar_versions set status = 'published' where id = $1`, [draftId]), 'aal1');
    expect(r.affectedRows).toBe(0);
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

  test('the team: the super admin appoints admins and reps; changes are audited and take effect at once', async () => {
    const set = (who: string | null, email: string, role: string, scopes: object[]) =>
      as(who, (q) => q(`select public.staff_set($1, $2, $3::jsonb)`, [email, role, JSON.stringify(scopes)]));
    const UG = [{ kind: 'calendar', scope: 'undergraduate' }];
    await expect(set(REP, 'student@example.com', 'rep', UG)).rejects.toThrow(/only admins/);
    await expect(set(null, 'student@example.com', 'rep', UG)).rejects.toThrow(/permission denied/);
    await expect(set(ADMIN, 'student@example.com', 'super_admin', UG)).rejects.toThrow(/admin or rep/);
    await expect(set(ADMIN, 'student@example.com', 'rep', [])).rejects.toThrow(/at least one area/);
    await expect(set(ADMIN, 'nobody@example.com', 'rep', UG)).rejects.toThrow(/signed in yet/);
    // Only people who already set up two-step sign-in can be appointed: otherwise whoever knows their
    // password could enrol their own authenticator and inherit the role.
    await expect(set(ADMIN, 'student@example.com', 'rep', UG)).rejects.toThrow(/two-step sign-in first/);
    await pg.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'unverified')`, [STUDENT]);
    await expect(set(ADMIN, 'student@example.com', 'rep', UG)).rejects.toThrow(/two-step sign-in first/);
    await pg.query(`update auth.mfa_factors set status = 'verified' where user_id = $1`, [STUDENT]);

    await set(ADMIN, 'Student@Example.com', 'rep', [...UG, { kind: 'subject', scope: 'CSE' }]);
    const mine = await as(STUDENT, (q) => q<{ role: string; scopes: object[]; mfa_ok: boolean }>(`select * from public.my_staff()`));
    expect(mine.rows[0]).toMatchObject({ role: 'rep', mfa_ok: false, scopes: [{ kind: 'calendar', scope: 'undergraduate' }, { kind: 'subject', scope: 'CSE' }] });

    const team = await as(ADMIN, (q) => q<{ email: string; role: string; is_you: boolean }>(`select * from public.staff_list()`));
    expect(team.rows[0]).toMatchObject({ email: 'owner@example.com', role: 'super_admin', is_you: true });
    expect(team.rows.map((r) => r.email)).toEqual(expect.arrayContaining(['student@example.com', 'grad-admin@example.com', 'rep@example.com']));

    // Removal applies on the next request, not at the next token refresh.
    await as(ADMIN, (q) => q(`select public.staff_remove($1)`, [STUDENT]));
    expect((await as(STUDENT, (q) => q(`select * from public.my_staff()`))).rows).toHaveLength(0);

    const log = await as(ADMIN, (q) => q<{ action: string }>(`select action from public.audit_log where entity = 'user' order by id`));
    expect(log.rows.map((r) => r.action)).toEqual(['staff.set', 'staff.removed']);
  });

  test('nobody can change or remove the super admin, or their own role', async () => {
    await expect(as(GRAD_ADMIN, (q) => q(`select public.staff_set('owner@example.com', 'rep', '[{"kind":"calendar","scope":"graduate"}]'::jsonb)`))).rejects.toThrow(
      /super admin cannot be changed/,
    );
    await expect(as(GRAD_ADMIN, (q) => q(`select public.staff_remove($1)`, [ADMIN]))).rejects.toThrow(/cannot remove this person/);
    await expect(as(ADMIN, (q) => q(`select public.staff_remove($1)`, [ADMIN]))).rejects.toThrow(/cannot remove yourself/);
    await expect(as(ADMIN, (q) => q(`select public.staff_set('owner@example.com', 'admin', '[{"kind":"calendar","scope":"graduate"}]'::jsonb)`))).rejects.toThrow(
      /your own role/,
    );
    // A second super admin is impossible even with direct table access.
    await expect(pg.query(`insert into public.staff (user_id, role) values ($1, 'super_admin')`, [STUDENT])).rejects.toThrow(/duplicate key/);
  });

  test('an admin manages reps only, only in their own areas, and only their own reps', async () => {
    const GRAD = [{ kind: 'calendar', scope: 'graduate' }];
    await expect(as(GRAD_ADMIN, (q) => q(`select public.staff_set('student@example.com', 'admin', $1::jsonb)`, [JSON.stringify(GRAD)]))).rejects.toThrow(
      /reps only/,
    );
    await expect(
      as(GRAD_ADMIN, (q) => q(`select public.staff_set('student@example.com', 'rep', '[{"kind":"calendar","scope":"undergraduate"}]'::jsonb)`)),
    ).rejects.toThrow(/areas you have yourself/);
    await as(GRAD_ADMIN, (q) => q(`select public.staff_set('student@example.com', 'rep', $1::jsonb)`, [JSON.stringify(GRAD)]));
    // The undergraduate reps belong to someone else.
    await expect(as(GRAD_ADMIN, (q) => q(`select public.staff_remove($1)`, [REP]))).rejects.toThrow(/cannot remove this person/);
    await expect(as(GRAD_ADMIN, (q) => q(`select public.staff_set('rep@example.com', 'rep', $1::jsonb)`, [JSON.stringify(GRAD)]))).rejects.toThrow(
      /managed by someone else/,
    );
    const team = await as(GRAD_ADMIN, (q) => q<{ email: string }>(`select email from public.staff_list()`));
    expect(team.rows.map((r) => r.email).sort()).toEqual(['grad-admin@example.com', 'student@example.com']);
    // The admin reads the audit log of their own areas and actions, not the undergraduate calendar's.
    const log = await as(GRAD_ADMIN, (q) => q<{ scope: string | null; actor: string }>(`select scope, actor from public.audit_log`));
    expect(log.rows.every((r) => r.scope === 'graduate' || r.actor === GRAD_ADMIN)).toBe(true);
    await as(GRAD_ADMIN, (q) => q(`select public.staff_remove($1)`, [STUDENT]));
  });

  test('assignments can expire', async () => {
    await as(ADMIN, (q) =>
      q(`select public.staff_set('student@example.com', 'rep', '[{"kind":"calendar","scope":"undergraduate"}]'::jsonb, now() + interval '1 day')`),
    );
    expect((await as(STUDENT, (q) => q(`select * from public.my_staff()`))).rows).toHaveLength(1);
    expect((await as(STUDENT, (q) => q<{ e: string | null }>(`select public.my_staff_ended() as e`))).rows[0]!.e).toBeNull();
    await pg.query(`update public.staff set expires_at = now() - interval '1 minute' where user_id = $1`, [STUDENT]);
    expect((await as(STUDENT, (q) => q(`select * from public.my_staff()`))).rows).toHaveLength(0);
    // The app can tell "staff access ended" from "never staff", so it doesn't set the account up as a student's.
    expect((await as(STUDENT, (q) => q<{ e: string | null }>(`select public.my_staff_ended() as e`))).rows[0]!.e).not.toBeNull();
    expect((await as(ADMIN, (q) => q<{ e: string | null }>(`select public.my_staff_ended() as e`))).rows[0]!.e).toBeNull();
    await as(ADMIN, (q) => q(`select public.staff_remove($1)`, [STUDENT]));
  });

  test('official PDFs: staff upload, students cannot, and nobody can swap a file afterwards', async () => {
    await as(REP, (q) => q(`insert into storage.objects (bucket_id, name) values ('calendar-pdfs', 'uiu-263/v2.pdf')`));
    await expect(as(STUDENT, (q) => q(`insert into storage.objects (bucket_id, name) values ('calendar-pdfs', 'evil.pdf')`))).rejects.toThrow(/row-level security/);
    // A rep of another series can't upload into this one.
    await expect(as(GRAD_ADMIN, (q) => q(`insert into storage.objects (bucket_id, name) values ('calendar-pdfs', 'uiu-263/fake.pdf')`))).rejects.toThrow(/row-level security/);
    // Insert-only: no update or delete, even for the uploader or the super admin.
    for (const who of [REP, ADMIN]) {
      expect((await as(who, (q) => q(`update storage.objects set name = 'uiu-263/v3.pdf' where bucket_id = 'calendar-pdfs'`))).affectedRows).toBe(0);
      expect((await as(who, (q) => q(`delete from storage.objects where bucket_id = 'calendar-pdfs'`))).affectedRows).toBe(0);
    }
  });

  test("the super admin's account can't be deleted; reps without areas belong to the super admin only", async () => {
    await expect(pg.query(`delete from auth.users where id = $1`, [ADMIN])).rejects.toThrow(/super admin cannot be deleted/);
    // OTHER_REP loses their areas: area admins can no longer see or change them.
    await pg.query(`delete from public.staff_scopes where user_id = $1`, [OTHER_REP]);
    await pg.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [OTHER_REP]);
    await expect(as(GRAD_ADMIN, (q) => q(`select public.staff_set('rep2@example.com', 'rep', '[{"kind":"calendar","scope":"graduate"}]'::jsonb)`))).rejects.toThrow(
      /managed by someone else/,
    );
    const seen = await as(GRAD_ADMIN, (q) => q<{ email: string }>(`select email from public.staff_list()`));
    expect(seen.rows.map((r) => r.email)).not.toContain('rep2@example.com');
  });

  test('someone who authored a published version can still delete their account; the version stays as published', async () => {
    const before = await pg.query<{ id: string; content: unknown; version: number }>(`select id, content, version from public.calendar_versions where created_by = $1 and status = 'published'`, [REP]);
    expect(before.rows.length).toBeGreaterThan(0);
    await pg.query(`delete from auth.users where id = $1`, [REP]);
    const after = await pg.query<{ created_by: string | null; content: unknown; version: number }>(`select created_by, content, version from public.calendar_versions where id = $1`, [before.rows[0]!.id]);
    expect(after.rows[0]).toEqual({ created_by: null, content: before.rows[0]!.content, version: before.rows[0]!.version });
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
