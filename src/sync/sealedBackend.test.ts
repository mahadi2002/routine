import { describe, expect, test } from 'vitest';
import { newDataKey, seal } from './crypto';
import { sealedBackend } from './sealedBackend';
import type { PushRow, RemoteRow, SyncBackend } from './sync';

const row = (id: string, data: unknown): RemoteRow => ({ tbl: 'tasks', id, data, deleted: false, updated_at: '2026-11-01T00:00:00.000Z', rev: 1 });

function server(rows: RemoteRow[]) {
  const pushed: PushRow[] = [];
  const inner: SyncBackend = {
    push: async (r) => (pushed.push(...r), r.map((x) => ({ ...x, rev: 2 }))),
    pull: async () => rows,
  };
  return { inner, pushed };
}

describe('moving off encryption', () => {
  test('new data is sent as it is', async () => {
    const { inner, pushed } = server([]);
    await sealedBackend(inner, null).push([{ tbl: 'tasks', id: 'a', data: { title: 'TEST' }, deleted: false, updated_at: 'now' }]);
    expect(pushed[0]!.data).toEqual({ title: 'TEST' });
  });

  test('old sealed rows are opened and saved back plain', async () => {
    const key = await newDataKey();
    const { inner, pushed } = server([row('a', await seal(key, { title: 'TEST' })), row('b', { title: 'already plain' })]);
    const api = sealedBackend(inner, key);
    const got = await api.pull(0, 100);
    expect(got.map((r) => r.data)).toEqual([{ title: 'TEST' }, { title: 'already plain' }]);
    expect(api.converted.size).toBe(1);
    expect(await api.convert('2026-11-09T00:00:00.000Z')).toBe(1);
    expect(pushed).toEqual([{ tbl: 'tasks', id: 'a', data: { title: 'TEST' }, deleted: false, updated_at: '2026-11-09T00:00:00.000Z' }]);
    expect(api.converted.size).toBe(0);
  });

  test('a sealed row without its key is an error, not data loss', async () => {
    const key = await newDataKey();
    const { inner } = server([row('a', await seal(key, { title: 'TEST' }))]);
    await expect(sealedBackend(inner, null).pull(0, 100)).rejects.toThrow(/password or recovery code/);
  });
});
