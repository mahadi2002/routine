import { describe, expect, test } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import { allDepartments, degreeRequirement, findDepartment, type Catalog } from './catalog';

/** The bundled programme list against UIU's published credit totals (admission site and school pages, 3 Nov 2026). */
describe('UIU programme data', () => {
  const depts = allDepartments(catalogFile as unknown as Catalog);
  test('every programme states the credits its degree needs', () => {
    expect(depts.filter((d) => !d.degreeCredits).map((d) => d.id)).toEqual([]);
  });
  test('published totals', () => {
    const credits = Object.fromEntries(depts.map((d) => [d.id, d.degreeCredits]));
    expect(credits).toMatchObject({ bba: 125, 'bba-ais': 125, mds: 39, eco: 122, cse: 141, ds: 138, eee: 140, ce: 151.5, english: 123, eds: 123, msj: 130, pharmacy: 160, bge: 140, mba: 60, emba: 45, mseco: 30, mscse: 36 });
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

describe('batch-specific figures', () => {
  const catalog = catalogFile as unknown as Catalog;
  test("BBA's batches need 125, 124 and 120 credits (SOBE programme requirement pages)", () => {
    const bba = findDepartment(catalog, 'bba');
    expect(degreeRequirement(bba, 'spring-2023-onwards').credits).toBe(125);
    expect(degreeRequirement(bba, 'spring-2021-fall-2022').credits).toBe(124);
    expect(degreeRequirement(bba, 'fall-2018-fall-2020').credits).toBe(120);
  });
  // Courses whose credits no source states. B.Pharm's hospital training is optional; the rest are in batches whose
  // students are past UIU's 7-year limit, or in BSECO lists that aren't intake batches.
  const UNKNOWN = new Set(['pharmacy/current-curriculum/PHR 4014', 'eco/first-curriculum/ECO 448', 'eco/course-summary-web/ECO 4348', 'eco/fall-2015-summer-2018/ECO 4348', 'bba/up-to-summer-2018/HRM 4363', 'bba/up-to-summer-2018/MIS 4396', 'bba-ais/up-to-summer-2018/CST 3108']);
  test('every course in every bundled curriculum has its credits, apart from the known unknowns', async () => {
    const missing: string[] = [];
    for (const d of allDepartments(catalog)) {
      const file = (await import(`../../data/uiu/courses/${d.id}.json`)).default as { curricula: { id: string; courses: { code: string; credits?: number }[] }[] };
      for (const c of file.curricula) for (const x of c.courses) if (!x.credits && !UNKNOWN.has(`${d.id}/${c.id}/${x.code}`)) missing.push(`${d.id}/${c.id}/${x.code}`);
    }
    expect(missing).toEqual([]);
  });
});

describe('BSECO Fall 2026 onwards', () => {
  test("has the department's 12-trimester course plan, adding up to the 122-credit degree", async () => {
    const eco = (await import('../../data/uiu/courses/eco.json')).default as { curricula: { id: string; courses: { code: string; credits?: number }[]; plan?: { courses: { code?: string }[] }[] }[] };
    const c = eco.curricula.find((x) => x.id === 'fall-2026-onwards')!;
    const credits = new Map(c.courses.map((x) => [x.code, x.credits ?? 0]));
    expect(c.plan).toHaveLength(12);
    // Elective and GED slots are 3 credits each.
    expect(c.plan!.flatMap((t) => t.courses).reduce((a, x) => a + (x.code ? credits.get(x.code)! : 3), 0)).toBe(122);
  });
});
