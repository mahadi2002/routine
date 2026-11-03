import 'fake-indexeddb/auto';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { RoutineDB, type UserTable } from '../../src/db/db';
import { saveAssessment, saveCourse, seed, setAttendance, toggleTaskDay } from '../../src/db/repo';
import { WEEK } from '../../src/engine/dates';
import { course } from '../../src/engine/test-helpers';
import { syncOnce, type PushRow, type RemoteRow, type SyncBackend } from '../../src/sync/sync';

/**
 * Phase 2 "done when": an edit made offline on a phone appears on a laptop after reconnecting.
 * The real sync engine talks to the real migration (push_records + RLS'd records) through a
 * backend that runs each call as the signed-in user, the way PostgREST does.
 */
const USER = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
let pg: PGlite;

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(readFileSync('supabase/tests/auth-shim.sql', 'utf8'));
  for (const f of readdirSync('supabase/migrations').sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  await pg.exec(`insert into auth.users (id) values ('${USER}'), ('${OTHER}')`);
  await pg.exec(`update public.profiles set setup_complete = true where user_id in ('${USER}', '${OTHER}')`);
});
afterAll(() => pg.close());

interface Row {
  tbl: UserTable;
  id: string;
  data: unknown;
  deleted: boolean;
  updated_at: Date;
  rev: string;
}
const toRemote = (r: Row): RemoteRow => ({ tbl: r.tbl, id: r.id, data: r.data, deleted: r.deleted, updated_at: r.updated_at.toISOString(), rev: Number(r.rev) });

function sqlBackend(userId: string, online: () => boolean = () => true): SyncBackend {
  const asUser = <T,>(fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>) => {
    if (!online()) return Promise.reject(new Error('offline'));
    return pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
      await tx.query('set local role authenticated');
      return fn(tx);
    });
  };
  return {
    push: (rows: PushRow[]) => asUser(async (tx) => (await tx.query<Row>('select * from public.push_records($1::jsonb)', [JSON.stringify(rows)])).rows.map(toRemote)),
    pull: (since: number, limit: number) =>
      asUser(async (tx) => (await tx.query<Row>('select * from public.records where rev > $1 order by rev limit $2', [since, limit])).rows.map(toRemote)),
  };
}

async function device() {
  const db = new RoutineDB(`sql-${Math.random()}`);
  await seed(db);
  return db;
}

test('an edit made offline on a phone appears on a laptop after reconnecting (real SQL + RLS)', async () => {
  let online = true;
  const phone = await device();
  const laptop = await device();
  const phoneApi = sqlBackend(USER, () => online);
  const laptopApi = sqlBackend(USER);

  await saveCourse(phone, course({ id: 'c1', code: 'CSE 1111', days: ['SAT', 'TUE'] }));
  await syncOnce(phone, phoneApi, USER);
  await syncOnce(laptop, laptopApi, USER);
  expect((await laptop.courses.get('c1'))?.code).toBe('CSE 1111');

  online = false;
  await new Promise((r) => setTimeout(r, 5));
  await saveCourse(phone, { ...(await phone.courses.get('c1'))!, teacher: 'Edited offline' });
  await saveAssessment(phone, { id: 'ct1', courseId: 'c1', type: 'ct', date: '2026-11-10', history: [], createdAt: '', updatedAt: '' });
  await setAttendance(phone, 'c1', '2026-11-03', 'present');
  await expect(syncOnce(phone, phoneApi, USER)).rejects.toThrow('offline');

  online = true;
  await syncOnce(phone, phoneApi, USER);
  await syncOnce(laptop, laptopApi, USER);
  expect((await laptop.courses.get('c1'))?.teacher).toBe('Edited offline');
  expect((await laptop.assessments.get('ct1'))?.type).toBe('ct');
  expect((await laptop.classLogs.get('c1|2026-11-03'))?.status).toBe('present');

  // One day of a repeating task, ticked on the laptop, reaches the phone; the next day stays open.
  const daily = { id: 't1', title: 'Study', due: '2026-11-02', repeat: { days: [...WEEK], until: '2026-11-30' }, done: false, priority: 'medium' as const, subtasks: [], createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' };
  await laptop.tasks.put(daily);
  await toggleTaskDay(laptop, daily, '2026-11-02');
  await syncOnce(laptop, laptopApi, USER);
  await syncOnce(phone, phoneApi, USER);
  expect((await phone.tasks.get('t1'))?.repeat?.until).toBe('2026-11-30');
  expect((await phone.taskLogs.get('t1|2026-11-02'))?.done).toBe(true);
  expect(await phone.taskLogs.get('t1|2026-11-03')).toBeUndefined();

  // Delete on the laptop reaches the phone as a tombstone.
  await laptop.assessments.delete('ct1');
  await syncOnce(laptop, laptopApi, USER);
  await syncOnce(phone, phoneApi, USER);
  expect(await phone.assessments.get('ct1')).toBeUndefined();

  // Another account syncing on its own device sees none of it.
  const stranger = await device();
  await syncOnce(stranger, sqlBackend(OTHER), OTHER);
  expect(await stranger.courses.count()).toBe(0);
  expect(await stranger.assessments.count()).toBe(0);
});
