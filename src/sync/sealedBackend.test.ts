import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { RoutineDB } from '../db/db';
import { saveCourse, seed } from '../db/repo';
import { course } from '../engine/test-helpers';
import { isSealed, newDataKey } from './crypto';
import { MemoryServer } from './memoryBackend';
import { sealedBackend } from './sealedBackend';
import { syncOnce } from './sync';

const U = 'user-1';
let n = 0;
async function device() {
  const db = new RoutineDB(`sealed-${++n}-${Math.random()}`);
  await seed(db);
  return db;
}

describe('end-to-end encrypted sync', () => {
  test("the server only ever holds sealed bodies, and the student's other device reads them", async () => {
    const server = new MemoryServer();
    const key = await newDataKey();
    const phone = await device();
    const laptop = await device();
    await saveCourse(phone, course({ id: 'c1', code: 'CSE 1111', title: 'TEST Structured Programming' }));
    await syncOnce(phone, sealedBackend(server.backendFor(U), key), U);

    const stored = server.rowsOf(U).filter((r) => !r.deleted);
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every((r) => isSealed(r.data))).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('Structured Programming');

    await syncOnce(laptop, sealedBackend(server.backendFor(U), key), U);
    expect((await laptop.courses.get('c1'))?.title).toBe('TEST Structured Programming');
  });

  test('rows saved before encryption are read as they are, then re-saved sealed', async () => {
    const server = new MemoryServer();
    const before = await device();
    await saveCourse(before, course({ id: 'c2', code: 'EEE 2101', title: 'TEST Circuits' }));
    // An older app version: plain sync.
    await syncOnce(before, server.backendFor(U), U);
    expect(server.rowsOf(U).some((r) => JSON.stringify(r.data).includes('TEST Circuits'))).toBe(true);

    const key = await newDataKey();
    const after = await device();
    const api = sealedBackend(server.backendFor(U), key);
    await syncOnce(after, api, U);
    expect((await after.courses.get('c2'))?.title).toBe('TEST Circuits');
    expect(api.plain.size).toBeGreaterThan(0);
    const resealed = await api.resealPlain(new Date(Date.now() + 60_000).toISOString());
    expect(resealed).toBeGreaterThan(0);
    expect(server.rowsOf(U).filter((r) => !r.deleted).every((r) => isSealed(r.data))).toBe(true);
    expect(JSON.stringify(server.rowsOf(U))).not.toContain('TEST Circuits');
    // And it still reads back.
    const third = await device();
    await syncOnce(third, sealedBackend(server.backendFor(U), key), U);
    expect((await third.courses.get('c2'))?.title).toBe('TEST Circuits');
  });
});
