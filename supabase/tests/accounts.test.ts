import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Profile photos (private, owner-only) and the optional publisher name on templates. */
const ALICE = '00000000-0000-4000-8000-0000000000a1';
const BOB = '00000000-0000-4000-8000-0000000000b1';
const REP = '00000000-0000-4000-8000-0000000000c1';

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}'), ('${REP}')`);
  // REP is a rep for CSE section templates (staff powers need a second factor: aal2).
  await db.exec(`insert into public.staff (user_id, role) values ('${REP}', 'rep'); insert into public.staff_scopes values ('${REP}', 'subject', 'CSE')`);
});
afterAll(() => db.close());

async function as<T>(user: string | null, fn: (q: PGlite['query']) => Promise<T>, extraClaims: Record<string, unknown> = {}): Promise<T> {
  const role = user ? 'authenticated' : 'anon';
  const claims = JSON.stringify(user ? { sub: user, role, app_metadata: {}, ...extraClaims } : { role });
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}

describe('avatars bucket', () => {
  test('is private, 1 MB, JPEG/PNG/WebP only', async () => {
    const b = await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'`);
    expect(b.rows).toEqual([{ public: false, file_size_limit: 1048576, allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'] }]);
  });

  test('a user uploads, reads and deletes only inside their own folder', async () => {
    await as(ALICE, (q) => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${ALICE}/avatar.webp`]));
    await expect(as(ALICE, (q) => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${BOB}/avatar.webp`]))).rejects.toThrow(/row-level security/);
    await expect(as(ALICE, (q) => q(`insert into storage.objects (bucket_id, name) values ('avatars', 'avatar.webp')`))).rejects.toThrow(/row-level security/);

    const own = await as(ALICE, (q) => q(`select name from storage.objects where bucket_id = 'avatars'`));
    expect(own.rows).toEqual([{ name: `${ALICE}/avatar.webp` }]);
    const others = await as(BOB, (q) => q(`select name from storage.objects where bucket_id = 'avatars'`));
    expect(others.rows).toEqual([]);
    const anon = await as(null, (q) => q(`select name from storage.objects where bucket_id = 'avatars'`));
    expect(anon.rows).toEqual([]);

    const bobDelete = await as(BOB, (q) => q(`delete from storage.objects where bucket_id = 'avatars'`));
    expect(bobDelete.affectedRows).toBe(0);
    const aliceDelete = await as(ALICE, (q) => q(`delete from storage.objects where bucket_id = 'avatars'`));
    expect(aliceDelete.affectedRows).toBe(1);
  });
});

describe('template author name', () => {
  let id = '';
  const template = { trimester_id: 'uiu-263', course_code: 'CSE 3421', section: 'A', kind: 'theory', title: 'Software Engineering', sessions: '[{"days":["SAT"],"start":"08:30","end":"09:50"}]' };

  test('optional, readable by anyone, and only the publisher changes it', async () => {
    const r = await as(ALICE, (q) =>
      q<{ id: string }>(
        `insert into public.section_templates (trimester_id, course_code, section, kind, title, sessions, author_name)
         values ($1, $2, $3, $4, $5, $6::jsonb, null) returning id`,
        [template.trimester_id, template.course_code, template.section, template.kind, template.title, template.sessions],
      ),
    );
    id = r.rows[0]!.id;
    await as(ALICE, (q) => q(`update public.section_templates set author_name = 'Test Student' where id = $1`, [id]));
    const seen = await as(null, (q) => q<{ author_name: string }>(`select author_name from public.section_templates where id = $1`, [id]));
    expect(seen.rows).toEqual([{ author_name: 'Test Student' }]);

    await expect(as(REP, (q) => q(`update public.section_templates set author_name = 'Someone else' where id = $1`, [id]), { aal: 'aal2' })).rejects.toThrow(
      /only the publisher/,
    );
    // A rep can still edit the content.
    await as(REP, (q) => q(`update public.section_templates set title = 'Software Engineering (rev)' where id = $1`, [id]), { aal: 'aal2' });
    await as(ALICE, (q) => q(`update public.section_templates set author_name = null where id = $1`, [id]));
  });

  test('blank or very long names are rejected', async () => {
    await expect(as(ALICE, (q) => q(`update public.section_templates set author_name = '   ' where id = $1`, [id]))).rejects.toThrow(/check/);
    await expect(as(ALICE, (q) => q(`update public.section_templates set author_name = $2 where id = $1`, [id, 'x'.repeat(81)]))).rejects.toThrow(/check/);
  });

  test('the publisher id is still never exposed', async () => {
    await expect(as(null, (q) => q(`select created_by from public.section_templates`))).rejects.toThrow(/permission denied/);
  });
});
