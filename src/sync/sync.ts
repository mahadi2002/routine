import type { RoutineDB, SyncMeta, UserTable } from '../db/db';
import { USER_TABLES } from '../db/db';
import { EPOCH, seed } from '../db/repo';

/**
 * Offline-first sync. No React or DOM: a mobile app can reuse it.
 *
 * - Local data stays the source of truth; sync runs in the background.
 * - Newest edit wins per record (by the record's `updatedAt`). Ties go to the server.
 * - Deletions are pushed as tombstones, never erased on the server.
 * - A "shadow" of each record's last synced version tells which local records
 *   changed (or were deleted) since the last sync, without hooking every write.
 */

export interface RemoteRow {
  tbl: UserTable;
  id: string;
  data: unknown;
  deleted: boolean;
  /** ISO timestamp of the edit. */
  updated_at: string;
  rev: number;
}

export interface PushRow {
  tbl: UserTable;
  id: string;
  data: unknown;
  deleted: boolean;
  updated_at: string;
}

export interface SyncBackend {
  /** Upserts rows (newest wins) and returns the server copy of every pushed key. */
  push(rows: PushRow[]): Promise<RemoteRow[]>;
  /** Rows changed after `sinceRev`, in rev order. */
  pull(sinceRev: number, limit: number): Promise<RemoteRow[]>;
}

/** This device holds another account's data; syncing would copy it into the account signing in. */
export class OtherAccountDataError extends Error {
  constructor() {
    super('This device has another account’s data.');
    this.name = 'OtherAccountDataError';
  }
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  cursor: number;
}

/** Local-only settings that never sync. */
const LOCAL_SETTINGS = new Set(['seeded']);
const PAGE = 500;

const PK: Record<UserTable, string> = {
  courses: 'id',
  assessments: 'id',
  events: 'id',
  tasks: 'id',
  categories: 'id',
  classLogs: 'key',
  taskLogs: 'key',
  settings: 'key',
  presets: 'id',
};

export const shadowKey = (tbl: UserTable, id: string) => `${tbl}:${id}`;

/** Key-order-independent JSON, so equal records always hash the same. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

/** 53-bit FNV-1a style hash of the stable JSON. */
export function hashRecord(v: unknown): string {
  const s = stableStringify(v);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h2 >>> 0) * 0x200000 + ((h1 >>> 0) & 0x1fffff)).toString(36);
}

const editTime = (rec: unknown): string => {
  const t = (rec as { updatedAt?: unknown } | undefined)?.updatedAt;
  return typeof t === 'string' ? t : EPOCH;
};

function table(db: RoutineDB, tbl: UserTable) {
  return db.table(tbl);
}

function syncable(tbl: UserTable, rec: Record<string, unknown>): boolean {
  return !(tbl === 'settings' && LOCAL_SETTINGS.has(rec.key as string));
}

/** Applies one server row unless an unsynced local edit is newer. */
async function applyRemote(db: RoutineDB, row: RemoteRow): Promise<'applied' | 'kept-local' | 'same' | 'unknown'> {
  // A table from a newer version of the app: leave it on the server until this device updates.
  if (!(USER_TABLES as readonly string[]).includes(row.tbl)) return 'unknown';
  const t = table(db, row.tbl);
  const local = (await t.get(row.id)) as Record<string, unknown> | undefined;
  const shadow = await db.syncShadow.get(shadowKey(row.tbl, row.id));
  const remoteHash = row.deleted ? '' : hashRecord(row.data);
  const localHash = local ? hashRecord(local) : '';
  const writeShadow = () => db.syncShadow.put({ key: shadowKey(row.tbl, row.id), hash: remoteHash, deleted: row.deleted });

  if (localHash === remoteHash) {
    await writeShadow();
    return 'same';
  }
  const lastSynced = shadow ? (shadow.deleted ? '' : shadow.hash) : '';
  const localDirty = localHash !== lastSynced;
  if (localDirty) {
    // A local delete has no timestamp: it counts as just now.
    const localTime = local ? editTime(local) : new Date().toISOString();
    if (localTime > row.updated_at) return 'kept-local';
  }
  if (row.deleted) await t.delete(row.id);
  else await t.put(row.data);
  await writeShadow();
  return 'applied';
}

/** Local records that changed since the last sync, plus tombstones for local deletes. */
export async function collectChanges(db: RoutineDB, now = new Date().toISOString()): Promise<PushRow[]> {
  const shadows = new Map((await db.syncShadow.toArray()).map((s) => [s.key, s]));
  const out: PushRow[] = [];
  const seen = new Set<string>();
  for (const tbl of USER_TABLES) {
    const pk = PK[tbl];
    for (const rec of (await table(db, tbl).toArray()) as Record<string, unknown>[]) {
      if (!syncable(tbl, rec)) continue;
      const id = String(rec[pk]);
      const key = shadowKey(tbl, id);
      seen.add(key);
      const s = shadows.get(key);
      if (s && !s.deleted && s.hash === hashRecord(rec)) continue;
      out.push({ tbl, id, data: rec, deleted: false, updated_at: editTime(rec) });
    }
  }
  for (const [key, s] of shadows) {
    if (s.deleted || seen.has(key)) continue;
    const i = key.indexOf(':');
    out.push({ tbl: key.slice(0, i) as UserTable, id: key.slice(i + 1), data: null, deleted: true, updated_at: now });
  }
  return out;
}

async function getMeta(db: RoutineDB): Promise<SyncMeta | undefined> {
  return db.syncMeta.get('state');
}

/** Whether the student has made anything on this device (the defaults seeded on first run don't count). */
async function hasStudentData(db: RoutineDB): Promise<boolean> {
  for (const t of ['courses', 'assessments', 'events', 'tasks', 'classLogs', 'taskLogs'] as const) if (await table(db, t).count()) return true;
  return !!(await db.settings.get('profile'));
}

/**
 * True when the data on this device belongs to a different account than `userId`: it was synced to that account, or
 * that account signed out and kept it here. Data made before ever signing in has no owner and joins the first account.
 */
export async function belongsToOtherAccount(db: RoutineDB, userId: string): Promise<boolean> {
  const owner = (await getMeta(db))?.userId ?? (await db.syncMeta.get('owner'))?.userId;
  return !!owner && owner !== userId && (await hasStudentData(db));
}

/**
 * One full sync round: pull everything new, then push local changes.
 * If the device was last synced by another account (or never), the shadow is reset,
 * so all local data is merged into this account.
 */
export async function syncOnce(db: RoutineDB, backend: SyncBackend, userId: string): Promise<SyncResult> {
  // Never copy one student's data into another's account (a shared phone or lab computer).
  if (await belongsToOtherAccount(db, userId)) throw new OtherAccountDataError();
  let meta = await getMeta(db);
  if (!meta || meta.userId !== userId) {
    await db.syncShadow.clear();
    meta = { key: 'state', userId, cursor: 0 };
    await db.syncMeta.bulkPut([meta, { key: 'owner', userId, cursor: 0 }]);
  }

  let pulled = 0;
  let cursor = meta.cursor;
  for (;;) {
    const page = await backend.pull(cursor, PAGE);
    await db.transaction('rw', [...USER_TABLES.map((t) => table(db, t)), db.syncShadow], async () => {
      for (const row of page) await applyRemote(db, row);
    });
    pulled += page.length;
    if (page.length) cursor = Math.max(cursor, ...page.map((r) => r.rev));
    await db.syncMeta.update('state', { cursor });
    if (page.length < PAGE) break;
  }

  const changes = await collectChanges(db);
  let pushed = 0;
  for (let i = 0; i < changes.length; i += PAGE) {
    const batch = changes.slice(i, i + PAGE);
    const server = await backend.push(batch);
    await db.transaction('rw', [...USER_TABLES.map((t) => table(db, t)), db.syncShadow], async () => {
      for (const row of server) await applyRemote(db, row);
    });
    pushed += batch.length;
  }
  await db.syncMeta.update('state', { lastSyncedAt: new Date().toISOString() });
  return { pulled, pushed, cursor };
}

/** Number of local changes waiting to be pushed. */
export async function pendingCount(db: RoutineDB): Promise<number> {
  return (await collectChanges(db)).length;
}

/**
 * Whether this device holds edits the server doesn't have. Only after a sync on this device: before the first one, what's
 * here is just the defaults, waiting for the student's data to arrive.
 */
export async function hasUnsavedEdits(db: RoutineDB): Promise<boolean> {
  return !!(await db.syncMeta.get('state')) && (await pendingCount(db)) > 0;
}

/**
 * Forget sync state (on sign-out). With `wipe`, also remove the student's data from this device and restore defaults;
 * without it, remember whose data stays here so a different account signing in later can't sync it as its own.
 */
export async function resetSync(db: RoutineDB, wipe: boolean): Promise<void> {
  await db.transaction('rw', [...USER_TABLES.map((t) => table(db, t)), db.syncShadow, db.syncMeta], async () => {
    const owner = (await getMeta(db))?.userId ?? (await db.syncMeta.get('owner'))?.userId;
    await db.syncShadow.clear();
    await db.syncMeta.clear();
    if (wipe) for (const t of USER_TABLES) await table(db, t).clear();
    else if (owner) await db.syncMeta.put({ key: 'owner', userId: owner, cursor: 0 });
  });
  if (wipe) await seed(db);
}
