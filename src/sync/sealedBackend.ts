import { isSealed, open, seal, type Sealed } from './crypto';
import type { PushRow, RemoteRow, SyncBackend } from './sync';

/**
 * Wraps a sync backend so record bodies leave the device sealed with the student's data key and come back opened.
 * Rows still stored plain on the server (saved before encryption) are opened as they are and remembered in
 * `plain`, so they can be re-saved sealed with `resealPlain()`.
 */
export interface SealedBackend extends SyncBackend {
  /** Keys (`tbl:id`) of rows the server still holds unsealed. */
  plain: Map<string, RemoteRow>;
  /** Re-saves every remembered plain row, sealed. The newer timestamp makes the server take it. */
  resealPlain(now?: string): Promise<number>;
}

export function sealedBackend(inner: SyncBackend, key: CryptoKey): SealedBackend {
  const plain = new Map<string, RemoteRow>();
  const openRow = async (r: RemoteRow): Promise<RemoteRow> => {
    if (r.deleted || r.data == null) return r;
    if (isSealed(r.data)) {
      plain.delete(`${r.tbl}:${r.id}`);
      return { ...r, data: await open(key, r.data as Sealed) };
    }
    plain.set(`${r.tbl}:${r.id}`, r);
    return r;
  };
  const sealRow = async (r: PushRow): Promise<PushRow> => (r.deleted || r.data == null ? r : { ...r, data: await seal(key, r.data) });
  const backend: SealedBackend = {
    plain,
    async push(rows) {
      const back = await inner.push(await Promise.all(rows.map(sealRow)));
      return Promise.all(back.map(openRow));
    },
    async pull(sinceRev, limit) {
      return Promise.all((await inner.pull(sinceRev, limit)).map(openRow));
    },
    async resealPlain(now = new Date().toISOString()) {
      const rows = [...plain.values()];
      for (let i = 0; i < rows.length; i += 500) {
        const batch = rows.slice(i, i + 500).map((r) => ({ tbl: r.tbl, id: r.id, data: r.data, deleted: r.deleted, updated_at: now }));
        await backend.push(batch);
      }
      return rows.length;
    },
  };
  return backend;
}
