import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Update 2: wrapped data keys, and sealed record bodies only, once an account has a key. */
const ALICE = '00000000-0000-4000-8000-0000000000c1';
const BOB = '00000000-0000-4000-8000-0000000000c2';
const W = { kdf: 'pbkdf2-sha256', iterations: 600000, salt: 'c2FsdA==', iv: 'aXY=', key: 'a2V5' };
const SEALED = { e: 1, iv: 'aXY=', ct: 'Y2lwaGVy' };

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into auth.users (id) values ($1), ($2)`, [ALICE, BOB]);
  await db.query(`update public.profiles set setup_complete = true`);
});
afterAll(() => db.close());

async function as<T>(user: string, fn: (q: PGlite['query']) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, role: 'authenticated' })]);
    await tx.query(`set local role authenticated`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}
test('no signed-in student can read or write the recovery copies', async () => {
  await db.query(`insert into public.key_escrow (user_id, sealed) values ($1, 'x')`, [ALICE]);
  await expect(as(ALICE, (q) => q(`select * from public.key_escrow`))).rejects.toThrow(/permission denied/);
  await expect(as(BOB, (q) => q(`insert into public.key_escrow (user_id, sealed) values ($1, 'y')`, [BOB]))).rejects.toThrow(/permission denied/);
});

const push = (q: PGlite['query'], data: unknown, at = '2026-11-08T10:00:00Z') =>
  q(`select * from public.push_records($1::jsonb)`, [JSON.stringify([{ tbl: 'tasks', id: 't1', data, deleted: false, updated_at: at }])]);

describe('data keys', () => {
  test('each student stores and reads only their own wrapped key', async () => {
    await as(ALICE, (q) => q(`insert into public.data_keys (user_id, by_password, by_recovery) values ($1, $2, $3)`, [ALICE, JSON.stringify(W), JSON.stringify(W)]));
    await expect(as(BOB, (q) => q(`insert into public.data_keys (user_id, by_recovery) values ($1, $2)`, [ALICE, JSON.stringify(W)]))).rejects.toThrow(/row-level security|duplicate/);
    expect((await as(BOB, (q) => q(`select user_id from public.data_keys`))).rows).toEqual([]);
    expect((await as(ALICE, (q) => q(`select user_id from public.data_keys`))).rows).toEqual([{ user_id: ALICE }]);
  });
  test('a wrapped key must have every part', async () => {
    await expect(as(BOB, (q) => q(`insert into public.data_keys (user_id, by_recovery) values ($1, '{"key":"x"}')`, [BOB]))).rejects.toThrow(/wrapped_shape/);
  });
});

describe('record bodies', () => {
  test('with an old key still present, plain bodies are accepted so the data can be converted', async () => {
    const ok = await as(ALICE, (q) => push(q, { title: 'TEST plain' }));
    expect(ok).toBeTruthy();
  });

  test('without a key yet (moving over), plain bodies still sync', async () => {
    const ok = await as(BOB, (q) => push(q, { title: 'TEST plain, before encryption' }));
    expect(ok.rows).toHaveLength(1);
  });
  test('an old tab cannot seal data again', async () => {
    await expect(as(ALICE, (q) => push(q, SEALED, '2026-11-09T10:00:00Z'))).rejects.toThrow(/row-level security/);
  });

  test('a copy of the records from before encryption is kept for a rollback, out of reach of users', async () => {
    await expect(as(ALICE, (q) => q(`select * from private.records_before_encryption`))).rejects.toThrow(/permission denied/);
  });
});

test('removing an account also clears its rows in the rollback copies', async () => {
  const GONE = '00000000-0000-4000-8000-0000000000c9';
  await db.query(`insert into auth.users (id) values ($1)`, [GONE]);
  for (const t of ['records_before_encryption', 'records_before_decrypt_20261109']) await db.query(`insert into private.${t} (user_id, tbl, id) values ($1, 'tasks', 't1'), ($2, 'tasks', 't1')`, [GONE, ALICE]);
  await db.query(`insert into private.data_keys_before_decrypt_20261109 (user_id) values ($1)`, [GONE]);
  await db.query(`insert into private.key_escrow_before_decrypt_20261109 (user_id) values ($1)`, [GONE]);
  await db.query(`delete from auth.users where id = $1`, [GONE]);
  for (const t of ['records_before_encryption', 'records_before_decrypt_20261109', 'data_keys_before_decrypt_20261109', 'key_escrow_before_decrypt_20261109']) {
    const left = await db.query<{ user_id: string }>(`select user_id from private.${t}`);
    expect(left.rows.map((r) => r.user_id), t).not.toContain(GONE);
  }
  // Other students' copies stay.
  expect((await db.query(`select 1 from private.records_before_decrypt_20261109 where user_id = $1`, [ALICE])).rows.length).toBeGreaterThan(0);
});
