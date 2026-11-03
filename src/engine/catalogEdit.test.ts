import { describe, expect, test } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import { findDepartment, type Catalog, type ProgrammeCourses } from './catalog';
import { catalogChanges, catalogProblems, courseChanges, courseFileProblems } from './catalogEdit';

const CATALOG = catalogFile as Catalog;
const clone = <T,>(x: T): T => structuredClone(x);
const files = Object.values(import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/*.json', { eager: true, import: 'default' }));

describe('checks before saving', () => {
  test('the bundled catalog and every bundled course file pass', () => {
    expect(catalogProblems(CATALOG)).toEqual([]);
    for (const f of files) expect([f.programme, courseFileProblems(f, findDepartment(CATALOG, f.programme))]).toEqual([f.programme, []]);
  });
  test('catalog mistakes are named', () => {
    const c = clone(CATALOG);
    const cse = c.schools.flatMap((s) => s.departments).find((d) => d.id === 'cse')!;
    cse.degreeCredits = 900;
    cse.calendar = 'weekend';
    cse.curricula[0]!.source = 'javascript:alert(1)';
    c.schools[0]!.departments.push({ ...clone(cse), name: 'TEST copy' });
    const p = catalogProblems(c);
    expect(p).toContain('Computer Science and Engineering: degree credits must be a number from 1 to 250.');
    expect(p.some((x) => /calendar must be/.test(x))).toBe(true);
    expect(p.some((x) => /must be a web link/.test(x))).toBe(true);
    expect(p.some((x) => /used twice/.test(x))).toBe(true);
    expect(catalogProblems({ ...c, schools: [] })).toEqual(['The catalog needs at least one school.']);
  });
  test('course mistakes are named: codes, duplicates, kinds, unknown batches', () => {
    const f = clone(files.find((x) => x.programme === 'cse')!);
    const cur = f.curricula[0]!;
    cur.courses.push({ ...cur.courses[0]! }, { code: 'intro', title: '', kind: 'theory' }, { code: 'CSE 9999', title: 'TEST', kind: 'seminar' as never });
    f.curricula.push({ id: 'nope', name: 'TEST batch', courses: [] });
    const p = courseFileProblems(f, findDepartment(CATALOG, 'cse'));
    expect(p.some((x) => /listed twice/.test(x))).toBe(true);
    expect(p.some((x) => /needs a course code/.test(x))).toBe(true);
    expect(p.some((x) => /needs a title/.test(x))).toBe(true);
    expect(p.some((x) => /theory or lab/.test(x))).toBe(true);
    expect(p).toContain("TEST batch: this batch isn't in the programme's curriculum list.");
    expect(courseFileProblems(f, undefined)).toEqual(['There is no programme "cse" in this catalog.']);
  });
});

describe('the preview before publishing', () => {
  test('lists added, removed and changed programmes with what changed', () => {
    const c = clone(CATALOG);
    const depts = c.schools.flatMap((s) => s.departments);
    depts.find((d) => d.id === 'cse')!.degreeCredits = 140;
    const school = c.schools.find((s) => s.departments.some((d) => d.id === 'ds'))!;
    school.departments = school.departments.filter((d) => d.id !== 'ds');
    c.schools[0]!.departments.push({ id: 'test-new', name: 'TEST Programme', level: 'undergraduate', calendar: 'undergraduate', curricula: [{ id: 'v1', name: 'TEST batch' }] });
    const ch = catalogChanges(CATALOG, c);
    expect(ch).toContainEqual({ kind: 'added', what: 'TEST Programme' });
    expect(ch.find((x) => x.kind === 'removed')?.what).toMatch(/Data Science/);
    expect(ch.find((x) => x.kind === 'changed' && x.what === 'Computer Science and Engineering')?.detail).toMatch(/degree credits \d+ → 140/);
    expect(catalogChanges(CATALOG, clone(CATALOG))).toEqual([]);
  });
  test('lists course changes batch by batch', () => {
    const before = files.find((x) => x.programme === 'cse')!;
    const after = clone(before);
    const cur = after.curricula[0]!;
    const first = cur.courses[0]!;
    first.credits = 4;
    const gone = cur.courses.pop()!;
    cur.courses.push({ code: 'CSE 4999', title: 'TEST Elective', kind: 'theory', credits: 3 });
    const ch = courseChanges(before, after);
    expect(ch).toContainEqual({ kind: 'changed', what: `${cur.name}: ${first.code} ${first.title}`, detail: 'credits 3 → 4' });
    expect(ch).toContainEqual({ kind: 'removed', what: `${cur.name}: ${gone.code} ${gone.title}` });
    expect(ch).toContainEqual({ kind: 'added', what: `${cur.name}: CSE 4999 TEST Elective` });
  });
});
