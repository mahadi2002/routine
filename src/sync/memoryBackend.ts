import type { PushRow, RemoteRow, SyncBackend } from './sync';

/**
 * In-memory server with the same rules as `public.push_records` and the RLS'd `records` table:
 * one store per user, newest updated_at wins, tombstones kept, a rev counter for pulls.
 */
export class MemoryServer {
  private rows = new Map<string, RemoteRow & { user: string }>();
  private rev = 0;

  backendFor(user: string, online: () => boolean = () => true): SyncBackend {
    const check = () => {
      if (!online()) throw new Error('offline');
    };
    return {
      push: async (changes: PushRow[]) => {
        check();
        for (const c of changes) {
          const k = `${user}|${c.tbl}|${c.id}`;
          const cur = this.rows.get(k);
          if (cur && !(cur.updated_at < c.updated_at)) continue;
          this.rows.set(k, { user, tbl: c.tbl, id: c.id, data: c.deleted ? null : structuredClone(c.data), deleted: c.deleted, updated_at: c.updated_at, rev: ++this.rev });
        }
        return changes.map((c) => this.strip(this.rows.get(`${user}|${c.tbl}|${c.id}`)!));
      },
      pull: async (since: number, limit: number) => {
        check();
        return [...this.rows.values()]
          .filter((r) => r.user === user && r.rev > since)
          .sort((a, b) => a.rev - b.rev)
          .slice(0, limit)
          .map((r) => this.strip(r));
      },
    };
  }

  rowsOf(user: string): RemoteRow[] {
    return [...this.rows.values()].filter((r) => r.user === user).map((r) => this.strip(r));
  }

  private strip(r: RemoteRow & { user: string }): RemoteRow {
    const { user: _user, ...rest } = r;
    return structuredClone(rest);
  }
}
