import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/** Phone notifications on the real SQL: own devices only, known push services, scheduling, claiming, clean-up. */
const ALICE = '00000000-0000-4000-8000-0000000000f1';
const BOB = '00000000-0000-4000-8000-0000000000f2';
const STAFF = '00000000-0000-4000-8000-0000000000f3';
const FCM = 'https://fcm.googleapis.com/fcm/send/TEST';
const BODY = 'A'.repeat(200);

let db: PGlite;
beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await db.query(`insert into private.signup_allowlist (email) values ('staff@example.com')`);
  await db.query(`insert into auth.users (id, email) values ($1, 'alice241001@bscse.uiu.ac.bd'), ($2, 'bob241002@bscse.uiu.ac.bd'), ($3, 'staff@example.com')`, [ALICE, BOB, STAFF]);
  await db.query(`insert into public.staff (user_id, role) values ($1, 'admin')`, [STAFF]);
});
afterAll(() => db.close());

function as<T>(user: string | 'service', fn: (q: PGlite['query']) => Promise<T>): Promise<T> {
  const role = user === 'service' ? 'service_role' : 'authenticated';
  const claims = user === 'service' ? { role } : { sub: user, role, aal: 'aal1' };
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.query(`set local role ${role}`);
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}
const subscribe = (user: string, endpoint: string) => as(user, (q) => q<{ id: string }>(`insert into public.push_subscriptions (endpoint) values ($1) returning id`, [endpoint])).then((r) => r.rows[0]!.id);
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

let sub = '';

describe('devices', () => {
  test('a student subscribes a device on a known push service; anywhere else is refused', async () => {
    sub = await subscribe(ALICE, FCM);
    await expect(subscribe(ALICE, 'https://evil.example.com/push')).rejects.toThrow(/check constraint/);
    await expect(subscribe(ALICE, 'http://fcm.googleapis.com/x')).rejects.toThrow(/check constraint/);
    await subscribe(ALICE, 'https://web.push.apple.com/TEST');
  });
  test('each sees only their own devices; staff accounts get none; at most 5 per account', async () => {
    expect((await as(BOB, (q) => q(`select * from public.push_subscriptions`))).rows).toEqual([]);
    await expect(subscribe(STAFF, 'https://fcm.googleapis.com/fcm/send/STAFF')).rejects.toThrow(/Staff accounts/);
    for (let i = 0; i < 3; i++) await subscribe(ALICE, `https://fcm.googleapis.com/fcm/send/MORE${i}`);
    await expect(subscribe(ALICE, 'https://fcm.googleapis.com/fcm/send/SIXTH')).rejects.toThrow(/5 devices/);
  });
});

describe('scheduling', () => {
  test('a device replaces its upcoming messages; out-of-range times are dropped; others cannot use the device', async () => {
    const items = [
      { send_at: at(10), body: BODY },
      { send_at: at(60 * 24 * 9), body: BODY },
      { send_at: at(-60), body: BODY },
    ];
    const n = await as(ALICE, (q) => q<{ n: number }>(`select public.push_schedule($1, $2) as n`, [sub, JSON.stringify(items)]));
    expect(n.rows[0]!.n).toBe(1);
    await as(ALICE, (q) => q(`select public.push_schedule($1, $2)`, [sub, JSON.stringify([{ send_at: at(5), body: BODY }, { send_at: at(-1), body: BODY }])]));
    const mine = await as(ALICE, (q) => q(`select id from public.push_messages`));
    expect(mine.rows).toHaveLength(2);
    await expect(as(BOB, (q) => q(`select public.push_schedule($1, '[]')`, [sub]))).rejects.toThrow(/Turn notifications on again/);
    expect((await as(BOB, (q) => q(`select * from public.push_messages`))).rows).toEqual([]);
    await expect(as(ALICE, (q) => q(`select public.push_schedule($1, $2)`, [sub, JSON.stringify([{ send_at: at(5), body: '<script>' }])]))).rejects.toThrow(/check constraint/);
    await expect(as(ALICE, (q) => q(`insert into public.push_messages (subscription_id, user_id, send_at, body) values ($1, $2, now(), $3)`, [sub, ALICE, BODY]))).rejects.toThrow(/permission denied/);
  });
});

describe('delivery', () => {
  test('only the service role claims due messages, once; a gone device is removed with its messages', async () => {
    await expect(as(ALICE, (q) => q(`select * from public.push_claim(10)`))).rejects.toThrow(/permission denied/);
    const first = await as('service', (q) => q<{ endpoint: string; body: string }>(`select * from public.push_claim(10)`));
    expect(first.rows.map((r) => r.endpoint)).toEqual([FCM]);
    expect((await as('service', (q) => q(`select * from public.push_claim(10)`))).rows).toEqual([]);
    await as('service', (q) => q(`select public.push_result($1, true, false)`, [sub]));
    const s = await db.query<{ last_sent_at: string | null }>(`select last_sent_at from public.push_subscriptions where id = $1`, [sub]);
    expect(s.rows[0]!.last_sent_at).not.toBeNull();
    await as('service', (q) => q(`select public.push_result($1, false, true)`, [sub]));
    expect((await db.query(`select 1 from public.push_subscriptions where id = $1`, [sub])).rows).toEqual([]);
    expect((await db.query(`select 1 from public.push_messages where subscription_id = $1`, [sub])).rows).toEqual([]);
  });
  test('ten failures in a row remove a device', async () => {
    const id = (await db.query<{ id: string }>(`select id from public.push_subscriptions where endpoint like '%MORE0'`)).rows[0]!.id;
    for (let i = 0; i < 10; i++) await as('service', (q) => q(`select public.push_result($1, false, false)`, [id]));
    expect((await db.query(`select 1 from public.push_subscriptions where id = $1`, [id])).rows).toEqual([]);
  });
});
