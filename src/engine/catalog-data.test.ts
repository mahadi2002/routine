import { describe, expect, test } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import { allDepartments, type Catalog } from './catalog';

/** The bundled programme list against UIU's published credit totals (admission site and school pages, 3 Nov 2026). */
describe('UIU programme data', () => {
  const depts = allDepartments(catalogFile as unknown as Catalog);
  test('every programme states the credits its degree needs', () => {
    expect(depts.filter((d) => !d.degreeCredits).map((d) => d.id)).toEqual([]);
  });
  test('published totals', () => {
    const credits = Object.fromEntries(depts.map((d) => [d.id, d.degreeCredits]));
    expect(credits).toMatchObject({ 'bba-ais': 125, mds: 39, eco: 122, cse: 141, ds: 138, eee: 140, ce: 151.5, english: 123, eds: 123, msj: 130, pharmacy: 160, bge: 140, mba: 60, emba: 45, mseco: 30, mscse: 36 });
  });
});

describe('BSCSE batches', () => {
  test('every batch a current student can be in has its course list and a 12-trimester plan', async () => {
    const cse = (await import('../../data/uiu/courses/cse.json')).default as { curricula: { id: string; courses: unknown[]; plan?: unknown[] }[] };
    for (const id of ['summer-2026-onwards', 'spring-2023-to-spring-2026', 'spring-2021-to-fall-2022', 'fall-2018-to-fall-2020']) {
      const b = cse.curricula.find((c) => c.id === id)!;
      expect(b.courses.length, id).toBeGreaterThan(90);
      expect(b.plan?.length, id).toBe(12);
    }
  });
});
