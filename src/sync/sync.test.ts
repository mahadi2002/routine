import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { RoutineDB } from '../db/db';
import { saveAssessment, saveCourse, seed, setAttendance, setSetting } from '../db/repo';
import { course } from '../engine/test-helpers';
import { MemoryServer } from './memoryBackend';
import { collectChanges, hashRecord, OtherAccountDataError, resetSync, stableStringify, syncOnce } from './sync';

const U = 'user-1';
let n = 0;
async function device() {
  const db = new RoutineDB(`dev-${++n}-${Math.random()}`);
  await seed(db);
  return db;
}

let clock = Date.parse('2026-11-03T04:00:00Z');
/** Each call moves the clock 1 minute forward, so edit order is explicit. */
const tick = () => vi.setSystemTime((clock += 60_000));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  tick();
});
afterEach(() => vi.useRealTimers());

describe('two devices, one account', () => {
  test('an edit made offline on a phone appears on the laptop after reconnecting', async () => {
    const server = new MemoryServer();
    let phoneOnline = true;
    const phone = await device();
    const laptop = await device();
    const phoneApi = server.backendFor(U, () => phoneOnline);
    const laptopApi = server.backendFor(U);

    // Set up on the phone, sync to the laptop.
    await saveCourse(phone, course({ id: 'c1', code: 'CSE 1111', days: ['SAT', 'TUE'] }));
    await phone.tasks.put({ id: 't1', title: 'Pay fee', done: false, priority: 'high', subtasks: [], createdAt: '', updatedAt: new Date().toISOString() });
    await syncOnce(phone, phoneApi, U);
    await syncOnce(laptop, laptopApi, U);
    expect((await laptop.courses.get('c1'))?.code).toBe('CSE 1111');

    // Phone goes offline and keeps working.
    phoneOnline = false;
    tick();
    await saveCourse(phone, { ...(await phone.courses.get('c1'))!, title: 'SPL (edited offline)' });
    await saveAssessment(phone, { id: 'ct1', courseId: 'c1', type: 'ct', date: '2026-11-10', history: [], createdAt: '', updatedAt: '' });
    await setAttendance(phone, 'c1', '2026-11-03', 'present');
    await phone.tasks.delete('t1');
    await expect(syncOnce(phone, phoneApi, U)).rejects.toThrow('offline');
    expect((await phone.courses.get('c1'))?.title).toBe('SPL (edited offline)'); // local data untouched
    expect((await collectChanges(phone)).map((c) => `${c.tbl}:${c.id}:${c.deleted}`).sort()).toEqual(
      ['assessments:ct1:false', 'classLogs:c1|2026-11-03:false', 'courses:c1:false', 'tasks:t1:true'].sort(),
    );

    // Meanwhile the laptop changes something else.
    tick();
    await setSetting(laptop, 'showTasks', false);
    await syncOnce(laptop, laptopApi, U);

    // Phone reconnects, then the laptop syncs.
    phoneOnline = true;
    await syncOnce(phone, phoneApi, U);
    await syncOnce(laptop, laptopApi, U);

    expect((await laptop.courses.get('c1'))?.title).toBe('SPL (edited offline)');
    expect((await laptop.assessments.get('ct1'))?.type).toBe('ct');
    expect((await laptop.classLogs.get('c1|2026-11-03'))?.status).toBe('present');
    expect(await laptop.tasks.get('t1')).toBeUndefined();
    expect((await phone.settings.get('showTasks'))?.value).toBe(false);
    // Deletion is a tombstone on the server, not erased.
    expect(server.rowsOf(U).find((r) => r.id === 't1')).toMatchObject({ deleted: true, data: null });
    // Both devices are fully in step.
    expect(await collectChanges(phone)).toEqual([]);
    expect(await collectChanges(laptop)).toEqual([]);
  });

  test('newest edit wins per record, whichever device syncs first', async () => {
    for (const order of [['a', 'b'], ['b', 'a']] as const) {
      const server = new MemoryServer();
      const a = await device();
      const b = await device();
      const api = { a: server.backendFor(U), b: server.backendFor(U) };
      const dbs = { a, b };
      await saveCourse(a, course({ id: 'c1', days: ['SAT'] }));
      await syncOnce(a, api.a, U);
      await syncOnce(b, api.b, U);

      tick();
      await saveCourse(a, { ...(await a.courses.get('c1'))!, teacher: 'Older edit' });
      tick();
      await saveCourse(b, { ...(await b.courses.get('c1'))!, teacher: 'Newer edit' });

      for (const d of order) await syncOnce(dbs[d], api[d], U);
      for (const d of order) await syncOnce(dbs[d], api[d], U);
      expect((await a.courses.get('c1'))?.teacher).toBe('Newer edit');
      expect((await b.courses.get('c1'))?.teacher).toBe('Newer edit');
    }
  });

  test('a delete wins over an older edit, and a newer edit wins over a delete', async () => {
    const server = new MemoryServer();
    const a = await device();
    const b = await device();
    const [apiA, apiB] = [server.backendFor(U), server.backendFor(U)];
    await saveCourse(a, course({ id: 'old', days: ['SAT'] }));
    await saveCourse(a, course({ id: 'keep', days: ['SUN'] }));
    await syncOnce(a, apiA, U);
    await syncOnce(b, apiB, U);

    tick();
    await saveCourse(b, { ...(await b.courses.get('old'))!, teacher: 'edited before delete' });
    tick();
    await a.courses.delete('old');
    await a.courses.delete('keep');
    await syncOnce(a, apiA, U);
    tick();
    await saveCourse(b, { ...(await b.courses.get('keep'))!, teacher: 'edited after delete' });
    await syncOnce(b, apiB, U);
    await syncOnce(a, apiA, U);

    expect(await b.courses.get('old')).toBeUndefined();
    expect((await a.courses.get('keep'))?.teacher).toBe('edited after delete');
  });

  test('first sign-in merges local data; seeded defaults never override real edits', async () => {
    const server = new MemoryServer();
    const phone = await device();
    tick();
    await phone.categories.update('club', { name: 'Robotics club', updatedAt: new Date().toISOString() });
    await saveCourse(phone, course({ id: 'c1', days: ['SAT'] }));
    await syncOnce(phone, server.backendFor(U), U);

    // A brand-new laptop has default categories (epoch timestamps); the phone's edit wins.
    const laptop = await device();
    await syncOnce(laptop, server.backendFor(U), U);
    expect((await laptop.categories.get('club'))?.name).toBe('Robotics club');
    expect(await laptop.courses.count()).toBe(1);
  });

  test('accounts are separate; signing out can remove data from the device', async () => {
    const server = new MemoryServer();
    const db = await device();
    await saveCourse(db, course({ id: 'mine', days: ['SAT'] }));
    await syncOnce(db, server.backendFor('alice'), 'alice');

    await resetSync(db, true);
    expect(await db.courses.count()).toBe(0);
    expect(await db.categories.count()).toBe(4); // defaults restored

    await syncOnce(db, server.backendFor('bob'), 'bob');
    expect(await db.courses.count()).toBe(0);
    expect(server.rowsOf('bob').some((r) => r.id === 'mine')).toBe(false);
    // Bob's defaults were pushed to Bob, not Alice.
    expect(server.rowsOf('alice').filter((r) => r.tbl === 'courses')).toHaveLength(1);
  });

  test('one student’s data kept on a shared device is never synced into another student’s account', async () => {
    const server = new MemoryServer();
    const db = await device();
    await setSetting(db, 'profile', { name: 'Alice', departmentId: 'cse', studentId: '011201234', updatedAt: '' });
    await saveCourse(db, course({ id: 'alice-course', days: ['SAT'] }));
    await syncOnce(db, server.backendFor('alice'), 'alice');

    // Alice signs out and keeps her data here; Bob signs in on the same device.
    await resetSync(db, false);
    await expect(syncOnce(db, server.backendFor('bob'), 'bob')).rejects.toBeInstanceOf(OtherAccountDataError);
    expect(server.rowsOf('bob')).toEqual([]);
    // Alice coming back is fine.
    await expect(syncOnce(db, server.backendFor('alice'), 'alice')).resolves.toBeDefined();
  });

  test('a session that ended without signing out still guards the data from the next account', async () => {
    const server = new MemoryServer();
    const db = await device();
    await saveCourse(db, course({ id: 'alice-course', days: ['SAT'] }));
    await syncOnce(db, server.backendFor('alice'), 'alice');
    await expect(syncOnce(db, server.backendFor('bob'), 'bob')).rejects.toBeInstanceOf(OtherAccountDataError);
    // Removing it lets Bob load his own.
    await resetSync(db, true);
    await expect(syncOnce(db, server.backendFor('bob'), 'bob')).resolves.toBeDefined();
    expect(server.rowsOf('bob').some((r) => r.id === 'alice-course')).toBe(false);
  });

  test('data made before ever signing in still joins the first account', async () => {
    const server = new MemoryServer();
    const db = await device();
    await saveCourse(db, course({ id: 'offline-first', days: ['SAT'] }));
    await syncOnce(db, server.backendFor(U), U);
    expect(server.rowsOf(U).some((r) => r.id === 'offline-first')).toBe(true);
  });

  test('the local-only "seeded" flag and sync bookkeeping never leave the device', async () => {
    const server = new MemoryServer();
    const db = await device();
    await syncOnce(db, server.backendFor(U), U);
    const tables = new Set(server.rowsOf(U).map((r) => `${r.tbl}:${r.id}`));
    expect(tables.has('settings:seeded')).toBe(false);
    expect([...tables].every((k) => !k.startsWith('sync'))).toBe(true);
  });
});

describe('hashing', () => {
  test('stable regardless of key order; undefined fields ignored', () => {
    expect(stableStringify({ b: 1, a: [1, { y: 2, x: undefined }] })).toBe('{"a":[1,{"y":2}],"b":1}');
    expect(hashRecord({ a: 1, b: 2 })).toBe(hashRecord({ b: 2, a: 1 }));
    expect(hashRecord({ a: 1 })).not.toBe(hashRecord({ a: 2 }));
  });
});
