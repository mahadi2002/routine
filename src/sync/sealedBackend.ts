import { isSealed, open, type Sealed } from './crypto';
import type { PushRow, RemoteRow, SyncBackend } from './sync';

export interface SealedBackend extends SyncBackend {
  /** Rows that arrived encrypted and were opened here; `convert` saves them back as plain rows. */
  converted: Map<string, RemoteRow>;
  convert: (now?: string) => Promise<number>;
}

/**
 * Student data is no longer encrypted. Everything is sent plain; rows saved by older versions arrive sealed, are opened
 * with the student's key (when there is one) and saved back plain. No React or DOM.
 */
export function sealedBackend(inner: SyncBackend, key: CryptoKey | null): SealedBackend {
  const converted = new Map<string, RemoteRow>();
  const openRow = async (r: RemoteRow): Promise<RemoteRow> => {
    if (r.deleted || r.data == null || !isSealed(r.data)) return r;
    if (!key) throw new Error('This data needs your password or recovery code to open.');
    const row = { ...r, data: await open(key, r.data as Sealed) };
    converted.set(`${r.tbl}:${r.id}`, row);
    return row;
  };
  const backend: SealedBackend = {
    converted,
    async push(rows: PushRow[]) {
      return Promise.all((await inner.push(rows)).map(openRow));
    },
    async pull(sinceRev, limit) {
      return Promise.all((await inner.pull(sinceRev, limit)).map(openRow));
    },
    async convert(now = new Date().toISOString()) {
      const rows = [...converted.values()];
      for (let i = 0; i < rows.length; i += 500) {
        await inner.push(rows.slice(i, i + 500).map((r) => ({ tbl: r.tbl, id: r.id, data: r.data, deleted: false, updated_at: now })));
      }
      converted.clear();
      return rows.length;
    },
  };
  return backend;
}
