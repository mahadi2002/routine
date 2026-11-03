import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, test } from 'vitest';
import { RoutineDB } from '../db/db';
import { saveCourse, seed, setSetting } from '../db/repo';
import { course } from '../engine/test-helpers';
import { newDataKey } from './crypto';
import { copyLegacyData, deleteVault, LEGACY_DB, loadVault, saveVault } from './vault';

const U = 'user-vault';
const memory = () => new RoutineDB(`mem-${Math.random()}`);

describe('the device vault', () => {
  test("a sealed snapshot restores into an empty database; the device keeps nothing readable", async () => {
    const key = await newDataKey();
    const db = memory();
    await seed(db);
    await saveCourse(db, course({ id: 'c1', code: 'CSE 1111', title: 'TEST Vault Course' }));
    await setSetting(db, 'profile', { name: 'TEST Vault Student', studentId: '999000700' });
    await saveVault(U, key, db);

    // What is on disk: one sealed blob, no names or IDs.
    const raw = await new Promise<unknown>((resolve) => {
      const r = indexedDB.open('routine-vault');
      r.onsuccess = () => {
        const g = r.result.transaction('vault').objectStore('vault').get(U);
        g.onsuccess = () => resolve(g.result);
      };
    });
    expect(JSON.stringify(raw)).not.toMatch(/Vault Course|Vault Student|999000700/);

    const next = memory();
    expect(await loadVault(U, key, next)).toBe(true);
    expect((await next.courses.get('c1'))?.title).toBe('TEST Vault Course');
    await expect(loadVault(U, await newDataKey(), memory())).rejects.toThrow();
    await deleteVault(U);
    expect(await loadVault(U, key, memory())).toBe(false);
  });

  test('data from before encryption is copied into the session at start-up (the account deletes the old copy once sealed)', async () => {
    const old = new RoutineDB(LEGACY_DB);
    await seed(old);
    await setSetting(old, 'profile', { name: 'TEST Legacy Student', studentId: '999000701' });
    old.close();
    const db = memory();
    expect(await copyLegacyData(db)).toBe(true);
    expect((await db.settings.get('profile'))?.value).toMatchObject({ name: 'TEST Legacy Student' });
    await Dexie.delete(LEGACY_DB);
    expect(await copyLegacyData(memory())).toBe(false);
  });
});
