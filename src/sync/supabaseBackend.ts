import type { SupabaseClient } from '@supabase/supabase-js';
import type { PushRow, RemoteRow, SyncBackend } from './sync';

/** Sync over Supabase: `push_records` RPC and the RLS-protected `records` table. */
export function supabaseBackend(client: SupabaseClient): SyncBackend {
  return {
    async push(rows: PushRow[]) {
      const { data, error } = await client.rpc('push_records', { changes: rows });
      if (error) throw new Error(error.message);
      return (data as RemoteRow[]).map(normalize);
    },
    async pull(sinceRev: number, limit: number) {
      const { data, error } = await client
        .from('records')
        .select('tbl,id,data,deleted,updated_at,rev')
        .gt('rev', sinceRev)
        .order('rev', { ascending: true })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data as RemoteRow[]).map(normalize);
    },
  };
}

/** Postgres returns timestamptz as "2026-10-29T10:00:00+00:00"; compare as ISO in UTC. */
function normalize(r: RemoteRow): RemoteRow {
  return { ...r, rev: Number(r.rev), updated_at: new Date(r.updated_at).toISOString() };
}
