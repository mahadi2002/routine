import Dexie from 'dexie';
import { RoutineDB } from '../db/db';
import { open, seal, type Sealed } from './crypto';

/**
 * The student's data at rest on this device. While the app is open it works from an in-memory database; what is kept
 * on the device is only one sealed snapshot of it per account, in the `routine-vault` IndexedDB database. The key that
 * opens it is kept on the device too, in a form that can't be copied out, until the student signs out, so the data
 * stays open between visits. No React or DOM.
 */
const VAULT_DB = 'routine-vault';
const STORE = 'vault';
/** A database of its own, so adding it doesn't need an upgrade that a tab still open on an older version would block. */
const KEYS_DB = 'routine-device-keys';
const KEYS_STORE = 'keys';
/** The database older versions kept the student's data in, unencrypted. */
export const LEGACY_DB = 'routine';

interface VaultRow {
  /** Written by older versions. */
  sealed?: Sealed;
  /** The copy a student chose to keep on this device. */
  plain?: Record<string, unknown[]>;
  savedAt: string;
}

function vault(name: string, store: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(store);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, name = VAULT_DB, store = STORE): Promise<T> {
  const d = await vault(name, store);
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(d.transaction(store, mode).objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    d.close();
  }
}

/** Every table of a database, as plain data. */
export async function snapshot(db: Dexie): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  await db.transaction('r', db.tables, async () => {
    for (const t of db.tables) out[t.name] = await t.toArray();
  });
  return out;
}

/** Replaces every table of `db` with a snapshot (tables the snapshot doesn't have are emptied). */
export async function restore(db: Dexie, snap: Record<string, unknown[]>): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await t.clear();
      const rows = snap[t.name];
      if (rows?.length) await t.bulkPut(rows);
    }
  });
}

/** Seals `db` with the data key and keeps it as this account's vault. */
export async function saveVault(userId: string, key: CryptoKey, db: Dexie): Promise<void> {
  const row: VaultRow = { sealed: await seal(key, await snapshot(db)), savedAt: new Date().toISOString() };
  await run('readwrite', (s) => s.put(row, userId));
}

/** Opens this account's vault into `db`. False when there is none; throws when the key doesn't open it. */
export async function loadVault(userId: string, key: CryptoKey, db: Dexie): Promise<boolean> {
  const row = await run<VaultRow | undefined>('readonly', (s) => s.get(userId) as IDBRequest<VaultRow | undefined>);
  if (!row?.sealed) return false;
  await restore(db, await open<Record<string, unknown[]>>(key, row.sealed));
  return true;
}

/** Keeps this account's data on this device, for students who asked for that in Settings. */
export async function saveLocalCopy(userId: string, db: Dexie): Promise<void> {
  const row: VaultRow = { plain: await snapshot(db), savedAt: new Date().toISOString() };
  await run('readwrite', (s) => s.put(row, userId));
}

/** Puts the copy kept on this device back into `db`. False when there is none. */
export async function loadLocalCopy(userId: string, db: Dexie): Promise<boolean> {
  const row = await run<VaultRow | undefined>('readonly', (s) => s.get(userId) as IDBRequest<VaultRow | undefined>);
  if (!row?.plain) return false;
  await restore(db, row.plain);
  return true;
}

export async function deleteVault(userId: string): Promise<void> {
  await run('readwrite', (s) => s.delete(userId));
}

/** Keeps a copy of the data key on this device that can be used but never read back. */
export async function keepDeviceKey(userId: string, key: CryptoKey): Promise<void> {
  if (!key.extractable) return; // It came from this store.
  const copy = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', key), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await run('readwrite', (s) => s.put(copy, userId), KEYS_DB, KEYS_STORE);
}

export async function loadDeviceKey(userId: string): Promise<CryptoKey | null> {
  return (await run<CryptoKey | undefined>('readonly', (s) => s.get(userId) as IDBRequest<CryptoKey | undefined>, KEYS_DB, KEYS_STORE)) ?? null;
}

export async function forgetDeviceKey(userId: string): Promise<void> {
  await run('readwrite', (s) => s.delete(userId), KEYS_DB, KEYS_STORE);
}

/** Whether this device keeps a sealed routine (shown on the sign-in screen; it opens after signing in). */
export async function hasAnyVault(): Promise<boolean> {
  return (await run<number>('readonly', (s) => s.count())) > 0;
}

/**
 * Data from before encryption, still unencrypted in the old database: copied into `db` at start-up, so it can be shown
 * and set up before signing in. The old database is deleted once the data is sealed in a vault (see the account).
 * False when there was nothing to copy.
 */
export async function copyLegacyData(db: Dexie): Promise<boolean> {
  if (!(await Dexie.exists(LEGACY_DB))) return false;
  const old = new RoutineDB(LEGACY_DB);
  try {
    const snap = await snapshot(old);
    const hasData = !!snap.settings?.some((s) => (s as { key: string }).key === 'profile') || ['courses', 'assessments', 'events', 'tasks', 'classLogs', 'taskLogs'].some((t) => snap[t]?.length);
    if (hasData) await restore(db, snap);
    return hasData;
  } finally {
    old.close();
  }
}
