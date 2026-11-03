import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import cseFile from '../../data/uiu/courses/cse.json';
import { loadProgrammeCourses, setCourseOverrides } from '../db/courses';
import { findDepartment, type Catalog, type ProgrammeCourses } from '../engine/catalog';
import { applyPublishedCatalog, refreshPublishedCatalog } from './publishedCatalog';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

/** Just enough of supabase-js for the two queries the catalog makes. */
function client(version: { version: number; content: Catalog } | null, files: { programme_id: string; content: ProgrammeCourses; catalog_versions: { version: number } }[]) {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    limit: () => q,
    maybeSingle: async () => ({ data: version, error: null }),
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: files, error: null }).then(ok),
  };
  return { from: () => q } as unknown as SupabaseClient;
}

const bundled = () => structuredClone(catalogFile) as Catalog;

describe('the published catalog', () => {
  beforeEach(() => {
    store.clear();
    setCourseOverrides(new Map());
  });

  test('nothing published: the bundled copy stays', async () => {
    expect(await refreshPublishedCatalog(client(null, []))).toBe(false);
    const target = bundled();
    expect(applyPublishedCatalog(target)).toBeNull();
    expect(target).toEqual(catalogFile);
  });

  test('a published version is saved, then applied at the next start; the newest course file of each programme wins', async () => {
    const content = bundled();
    findDepartment(content, 'cse')!.name = 'TEST Computer Science';
    const older = structuredClone(cseFile) as ProgrammeCourses;
    const newer = structuredClone(cseFile) as ProgrammeCourses;
    newer.curricula[0]!.courses[0]!.title = 'TEST Newer Title';
    const files = [
      { programme_id: 'cse', content: newer, catalog_versions: { version: 3 } },
      { programme_id: 'cse', content: older, catalog_versions: { version: 2 } },
    ];
    expect(await refreshPublishedCatalog(client({ version: 3, content }, files))).toBe(true);
    expect(await refreshPublishedCatalog(client({ version: 3, content }, files))).toBe(false);

    const target = bundled();
    expect(applyPublishedCatalog(target)).toBe(3);
    expect(findDepartment(target, 'cse')!.name).toBe('TEST Computer Science');
    expect((await loadProgrammeCourses('cse'))!.curricula[0]!.courses[0]!.title).toBe('TEST Newer Title');
    // Programmes not edited since still come from the bundled files.
    expect((await loadProgrammeCourses('eee'))!.programme).toBe('eee');
  });

  test('a saved catalog that does not check out is ignored', async () => {
    const broken = { ...bundled(), schools: [] };
    store.set('routine-published-catalog', JSON.stringify({ version: 9, content: broken, courses: {} }));
    const target = bundled();
    expect(applyPublishedCatalog(target)).toBeNull();
    expect(target.schools.length).toBeGreaterThan(0);
  });

  test('when everything is unpublished the saved copy is removed', async () => {
    store.set('routine-published-catalog', JSON.stringify({ version: 1, content: bundled(), courses: {} }));
    await refreshPublishedCatalog(client(null, []));
    expect(store.size).toBe(0);
  });
});
