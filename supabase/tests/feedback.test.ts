import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Feedback and bug reports on the real SQL: who sees and changes what, limits, replies, screenshots. */

const OWNER = '00000000-0000-4000-8000-0000000000a1';
const ADMIN = '00000000-0000-4000-8000-0000000000a2';
const REP = '00000000-0000-4000-8000-0000000000a3';
const STUDENT = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const BUSY = '00000000-0000-4000-8000-0000000000b3';
const STAFF = new Set([OWNER, ADMIN, REP]);

let pg: PGlite;
type Q = PGlite['query'];

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  for (const id of [OWNER, ADMIN, REP, STUDENT, OTHER, BUSY]) {
    // Test addresses outside UIU, allowed as the super admin allows staff accounts.
    await pg.query(`insert into private.signup_allowlist (email) values ($1)`, [`${id.slice(-2)}@routine.test`]);
    await pg.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id.slice(-2)}@routine.test`]);
  }
  await pg.exec(`
    insert into public.staff (user_id, role) values ('${OWNER}', 'super_admin'), ('${ADMIN}', 'admin'), ('${REP}', 'rep');
    insert into public.staff_scopes values ('${ADMIN}', 'calendar', 'graduate'), ('${REP}', 'calendar', 'undergraduate');
  `);
});
afterAll(() => pg.close());

function as<T>(user: string | null, fn: (q: Q) => Promise<T>, aal?: 'aal1' | 'aal2'): Promise<T> {
  const role = user ? 'authenticated' : 'anon';
  const claims = user ? { sub: user, role, app_metadata: {}, aal: aal ?? (STAFF.has(user) ? 'aal2' : 'aal1') } : { role };
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as Q);
  });
}

const send = (user: string, message = 'The Today page shows the wrong room.', extra = '') =>
  as(user, (q) => q<{ id: string; status: string }>(`insert into public.feedback_reports (type, message, page, programme, batch${extra ? ', status' : ''}) values ('bug', $1, '#/today', 'cse', 'summer-2026-onwards'${extra ? `, '${extra}'` : ''}) returning id, status`, [message]));

let report = '';

describe('sending', () => {
  test('a student sends a report as themself; the status always starts as new', async () => {
    const r = await send(STUDENT, 'The Today page shows the wrong room.', 'resolved');
    report = r.rows[0]!.id;
    expect(r.rows[0]!.status).toBe('new');
    await expect(as(STUDENT, (q) => q(`insert into public.feedback_reports (user_id, type, message) values ($1, 'bug', 'Pretending to be someone else')`, [OTHER]))).rejects.toThrow(/row-level security/);
    await expect(as(null, (q) => q(`insert into public.feedback_reports (type, message) values ('bug', 'Signed-out report attempt')`))).rejects.toThrow(/permission denied/);
  });
  test('length, type and page rules hold whatever the app sends', async () => {
    await expect(send(STUDENT, 'too short')).rejects.toThrow(/check constraint/);
    await expect(send(STUDENT, 'x'.repeat(2001))).rejects.toThrow(/check constraint/);
    await expect(as(STUDENT, (q) => q(`insert into public.feedback_reports (type, message) values ('praise', 'Not a known type at all')`))).rejects.toThrow(/check constraint/);
    await expect(as(STUDENT, (q) => q(`insert into public.feedback_reports (type, message, page) values ('bug', 'A page with a query string', '#/x?token=1')`))).rejects.toThrow(/check constraint/);
  });
  test('at most 5 reports an hour per account', async () => {
    for (let i = 0; i < 5; i++) await send(BUSY, `Report number ${i + 1} from a busy student`);
    await expect(send(BUSY, 'The sixth report this hour')).rejects.toThrow(/5 reports in the last hour/);
    // Someone else is unaffected.
    await expect(send(OTHER, 'A report from another student')).resolves.toBeDefined();
  });
});

describe('who sees and changes what', () => {
  test('students see only their own reports; signed-out visitors none', async () => {
    expect((await as(STUDENT, (q) => q(`select id from public.feedback_reports`))).rows.map((r) => (r as { id: string }).id)).toEqual([report]);
    expect((await as(OTHER, (q) => q(`select id from public.feedback_reports where id = $1`, [report]))).rows).toEqual([]);
    await expect(as(null, (q) => q(`select id from public.feedback_reports`))).rejects.toThrow(/permission denied/);
  });
  test('admins and the super admin see every report; reps and staff without a second factor do not', async () => {
    for (const who of [OWNER, ADMIN]) expect((await as(who, (q) => q(`select count(*)::int as n from public.feedback_reports`))).rows[0]).toMatchObject({ n: 7 });
    expect((await as(REP, (q) => q(`select id from public.feedback_reports`))).rows).toEqual([]);
    expect((await as(ADMIN, (q) => q(`select id from public.feedback_reports`), 'aal1')).rows).toEqual([]);
  });
  test('a student can’t change the status or the message; they can mark replies seen', async () => {
    await expect(as(STUDENT, (q) => q(`update public.feedback_reports set status = 'resolved' where id = $1`, [report]))).rejects.toThrow(/only the team/);
    await expect(as(STUDENT, (q) => q(`update public.feedback_reports set message = 'Changed after sending it' where id = $1`, [report]))).rejects.toThrow(/permission denied/);
    expect((await as(STUDENT, (q) => q(`update public.feedback_reports set seen_reply_at = now() where id = $1`, [report]))).affectedRows).toBe(1);
    // Nor anyone else's report.
    expect((await as(OTHER, (q) => q(`update public.feedback_reports set seen_reply_at = now() where id = $1`, [report]))).affectedRows).toBe(0);
  });
  test('an admin changes the status, and it is in the audit log', async () => {
    expect((await as(ADMIN, (q) => q(`update public.feedback_reports set status = 'in_progress' where id = $1`, [report]))).affectedRows).toBe(1);
    const log = await pg.query(`select action, details from public.audit_log where entity = 'feedback_report' and entity_id = $1`, [report]);
    expect(log.rows).toEqual([{ action: 'feedback.status', details: { from: 'new', to: 'in_progress' } }]);
    await expect(as(ADMIN, (q) => q(`update public.feedback_reports set status = 'done' where id = $1`, [report]))).rejects.toThrow(/check constraint/);
    // An admin can't mark a student's replies as seen for them.
    await expect(as(ADMIN, (q) => q(`update public.feedback_reports set seen_reply_at = now() where id = $1`, [report]))).rejects.toThrow(/only the sender/);
  });
});

describe('replies', () => {
  test('the team replies; the student reads it on their report, nobody else does', async () => {
    await as(ADMIN, (q) => q(`insert into public.feedback_replies (report_id, body) values ($1, 'Thanks, fixed in the next update.')`, [report]));
    expect((await as(STUDENT, (q) => q(`select body from public.feedback_replies where report_id = $1`, [report]))).rows).toEqual([{ body: 'Thanks, fixed in the next update.' }]);
    expect((await as(OTHER, (q) => q(`select body from public.feedback_replies where report_id = $1`, [report]))).rows).toEqual([]);
    const r = await as(STUDENT, (q) => q<{ last_reply_at: string | null }>(`select last_reply_at from public.feedback_reports where id = $1`, [report]));
    expect(r.rows[0]!.last_reply_at).not.toBeNull();
  });
  test('students and reps can’t reply; nobody replies as someone else', async () => {
    for (const who of [STUDENT, REP]) await expect(as(who, (q) => q(`insert into public.feedback_replies (report_id, body) values ($1, 'Replying where I should not')`, [report]))).rejects.toThrow(/row-level security/);
    await expect(as(ADMIN, (q) => q(`insert into public.feedback_replies (report_id, author_id, body) values ($1, $2, 'Forged author')`, [report, OWNER]))).rejects.toThrow(/row-level security/);
  });
});

describe('screenshots', () => {
  test('the sender uploads into their own folder and attaches it once; others can’t read it; handlers can', async () => {
    const path = `${STUDENT}/${report}.png`;
    await as(STUDENT, (q) => q(`insert into storage.objects (bucket_id, name) values ('feedback-screenshots', $1)`, [path]));
    await expect(as(STUDENT, (q) => q(`insert into storage.objects (bucket_id, name) values ('feedback-screenshots', $1)`, [`${OTHER}/${report}.png`]))).rejects.toThrow(/row-level security/);
    expect((await as(STUDENT, (q) => q(`update public.feedback_reports set screenshot_path = $1 where id = $2`, [path, report]))).affectedRows).toBe(1);
    await expect(as(STUDENT, (q) => q(`update public.feedback_reports set screenshot_path = $1 where id = $2`, [`${STUDENT}/${report}.jpg`, report]))).rejects.toThrow(/added once/);
    expect((await as(OTHER, (q) => q(`select name from storage.objects where bucket_id = 'feedback-screenshots'`))).rows).toEqual([]);
    expect((await as(REP, (q) => q(`select name from storage.objects where bucket_id = 'feedback-screenshots'`))).rows).toEqual([]);
    expect((await as(ADMIN, (q) => q(`select name from storage.objects where bucket_id = 'feedback-screenshots'`))).rows).toEqual([{ name: path }]);
    // Nobody swaps or deletes a screenshot through the API.
    expect((await as(STUDENT, (q) => q(`delete from storage.objects where bucket_id = 'feedback-screenshots'`))).affectedRows).toBe(0);
  });
  test('the bucket only takes PNG, JPEG or WebP up to 2 MB', async () => {
    const b = await pg.query<{ file_size_limit: number; allowed_mime_types: string[]; public: boolean }>(`select file_size_limit, allowed_mime_types, public from storage.buckets where id = 'feedback-screenshots'`);
    expect(b.rows[0]).toEqual({ file_size_limit: 2097152, allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp'], public: false });
  });
});
