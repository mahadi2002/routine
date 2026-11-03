import { describe, expect, test } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import cseFile from '../../data/uiu/courses/cse.json';
import { allDepartments, calendarIdFor, codeKey, curriculumCourses, degreeRequirement, findCatalogCourse, findDepartment, termPlan, type Catalog, type ProgrammeCourses } from './catalog';
import { batchStart, greetName, maxTerm, normalizeStudentId, shiftTrimester, startedBeforeBatch, validateProfile } from './profile';

const CATALOG = catalogFile as Catalog;
const COURSE_FILES = import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/*.json', { eager: true, import: 'default' });

describe('validateProfile', () => {
  const ids = new Set(['cse']);
  const ok = { name: 'Test Student', departmentId: 'cse', studentId: '011 201-234' };
  test('a complete profile passes; spaces and dashes in the ID are allowed', () => {
    expect(validateProfile(ok, ids)).toEqual({});
    expect(normalizeStudentId(ok.studentId)).toBe('011201234');
  });
  test('every field is required and checked', () => {
    expect(validateProfile({ name: ' ', departmentId: 'x', studentId: '' }, ids)).toEqual({
      name: 'Enter your name.',
      departmentId: 'Choose your programme.',
      studentId: 'Enter your student ID.',
    });
    expect(validateProfile({ ...ok, studentId: '12ab' }, ids).studentId).toBe('A student ID is 6 to 12 digits.');
    expect(validateProfile({ ...ok, name: 'x'.repeat(81) }, ids).name).toBe('Use at most 80 characters.');
  });
});

describe('curriculum batches and intake', () => {
  test('trimester arithmetic and batch starts', () => {
    expect(shiftTrimester('263', -2)).toBe('261');
    expect(shiftTrimester('261', -1)).toBe('253');
    expect(shiftTrimester('253', 1)).toBe('261');
    expect(batchStart('Summer 2026 onwards')).toBe('262');
    expect(batchStart('Spring 2023-Summer 2026')).toBe('231');
    expect(batchStart('Batch 233 curriculum')).toBeUndefined();
  });
  test('a 3rd-trimester student in Fall 2026 started in Spring 2026, before the Summer 2026 batch', () => {
    expect(startedBeforeBatch('263', 3, 'Summer 2026 onwards')).toBe(true);
    expect(startedBeforeBatch('263', 2, 'Summer 2026 onwards')).toBe(false);
    expect(startedBeforeBatch('263', 9, 'Current curriculum')).toBe(false);
  });
});

describe('setup fields', () => {
  const ids = new Set(['cse']);
  const ok = { name: 'Mahadi Hasan Tanmay', departmentId: 'cse', studentId: '011201234', curriculumId: 'summer-2026-onwards', termNumber: 3 };
  const batches = new Set(['summer-2026-onwards']);
  test('batch and term are required when the programme has batches', () => {
    expect(validateProfile(ok, ids, batches)).toEqual({});
    expect(validateProfile({ ...ok, curriculumId: undefined, termNumber: undefined }, ids, batches)).toEqual({
      curriculumId: 'Choose your curriculum.',
      termNumber: 'Enter which trimester you are in.',
    });
    expect(validateProfile({ ...ok, termNumber: 0 }, ids, batches).termNumber).toBe('Use a number from 1 to 21.');
    expect(validateProfile({ ...ok, termNumber: 2.5 }, ids, batches).termNumber).toBe('Use a number from 1 to 21.');
    expect(validateProfile({ ...ok, greetingName: 'x'.repeat(41) }, ids, batches).greetingName).toBe('Use at most 40 characters.');
  });
  test("the longest term follows UIU's maximum study period for each programme", () => {
    expect(maxTerm({ level: 'undergraduate', calendar: 'undergraduate' })).toBe(21);
    expect(maxTerm({ level: 'graduate', calendar: 'graduate' })).toBe(15);
    expect(maxTerm({ level: 'undergraduate', calendar: 'pharmacy' })).toBe(14);
    expect(validateProfile({ ...ok, termNumber: 21 }, ids, batches, 21)).toEqual({});
    expect(validateProfile({ ...ok, termNumber: 16 }, ids, batches, 15).termNumber).toBe('Use a number from 1 to 15.');
    expect(validateProfile({ ...ok, termNumber: 15 }, ids, batches, 14).termNumber).toBe('Use a number from 1 to 14.');
  });
  test('greetings use the chosen name, else the first name', () => {
    expect(greetName(ok)).toBe('Mahadi');
    expect(greetName({ ...ok, greetingName: ' Tanmay ' })).toBe('Tanmay');
  });
});

describe('catalog', () => {
  test('department calendars map to trimester ids', () => {
    expect(calendarIdFor({ calendar: 'undergraduate' }, '263')).toBe('uiu-263');
    expect(calendarIdFor({ calendar: 'graduate' }, '263')).toBe('uiu-263-graduate');
  });
  test('BPharm follows its own calendar: the undergraduate one does not list it', () => {
    // The Fall 2026 undergraduate calendar names BBA, BBA in AIS, BSECO, BSCSE, BSEEE, BSDS, BSCE,
    // BSSEDS, BSSMSJ, BA in English and BSBGE, but not BPharm.
    const pharmacy = findDepartment(CATALOG, 'pharmacy')!;
    expect(pharmacy.calendar).toBe('pharmacy');
    expect(calendarIdFor(pharmacy, '263')).toBe('uiu-263-pharmacy');
  });
  test('course codes match without spaces or case', () => {
    const cse = curriculumCourses(cseFile as ProgrammeCourses);
    expect(codeKey('cse 3421')).toBe('CSE3421');
    expect(findCatalogCourse(cse, 'cse3421')?.title).toBe('Software Engineering');
    expect(findCatalogCourse(cse, 'CSE 9999')).toBeUndefined();
  });
  test('all 12 undergraduate and 6 graduate programmes, in 4 schools', () => {
    const depts = allDepartments(CATALOG);
    expect(CATALOG.schools).toHaveLength(4);
    expect(depts.filter((d) => d.level === 'undergraduate')).toHaveLength(12);
    expect(depts.filter((d) => d.level === 'graduate').map((d) => d.program)).toEqual(['MBA', 'EMBA', 'MSECO', 'MIHRM', 'MSCSE', 'MDS']);
  });
  test('the bundled catalog is well-formed', () => {
    const depts = allDepartments(CATALOG);
    expect(depts.length).toBeGreaterThan(0);
    expect(new Set(depts.map((d) => d.id)).size).toBe(depts.length);
    for (const d of depts) {
      expect(['undergraduate', 'graduate']).toContain(d.level);
      // A programme follows its level's calendar unless UIU publishes a separate one for it (Pharmacy).
      expect(d.calendar).toBe(d.id === 'pharmacy' ? 'pharmacy' : d.level);
      expect(d.curricula.length, `${d.id} has no curriculum`).toBeGreaterThan(0);
      const file = COURSE_FILES[`../../data/uiu/courses/${d.id}.json`]!;
      expect(file.curricula.map((c) => c.id)).toEqual(d.curricula.map((c) => c.id));
      for (const cu of file.curricula) {
        const codes = cu.courses.map((c) => codeKey(c.code));
        expect(new Set(codes).size, `${d.id}/${cu.id} has duplicate course codes`).toBe(codes.length);
        for (const c of cu.courses) {
          expect(c.code).toMatch(/^[A-Z]{2,5} \d{3,4}[A-Z]?$/);
          expect(c.title.trim()).not.toBe('');
          expect(c.title).not.toContain('\ufffd');
          expect(['theory', 'lab']).toContain(c.kind);
        }
      }
    }
    expect(Object.keys(COURSE_FILES)).toHaveLength(depts.length);
    // Thousands of checks: room for a slow machine.
  }, 20_000);
  test('the curriculum suggests courses for each term', () => {
    const t3 = termPlan(cseFile as ProgrammeCourses, 'summer-2026-onwards', 3);
    expect(t3.map((c) => c.code)).toEqual(['MATH 2183', 'PHY 2105', 'PHY 2106', 'CSE 2215', 'CSE 2216']);
    expect(t3[4]).toMatchObject({ title: 'Data Structure and Algorithms I Laboratory', kind: 'lab' });
    expect(termPlan(cseFile as ProgrammeCourses, undefined, 99)).toEqual([]);
  });
  test('an unknown, missing or course-less curriculum falls back to the current batch', () => {
    const file = {
      programme: 'x',
      curricula: [
        { id: 'new', name: 'New', courses: [{ code: 'A 1001', title: 'A', kind: 'theory' }] },
        { id: 'old', name: 'Old', courses: [] },
      ],
    } as ProgrammeCourses;
    // An older batch known only by its degree figures still gets the nearest course list.
    expect(curriculumCourses(file, 'old')).toHaveLength(1);
    expect(curriculumCourses(file, 'gone')).toHaveLength(1);
    expect(curriculumCourses(file)).toHaveLength(1);
    expect(curriculumCourses(undefined)).toEqual([]);
  });
  test('degree credits are the batch’s own only when the student chose that batch', () => {
    const cse = findDepartment(catalogFile as Catalog, 'cse');
    expect(degreeRequirement(cse, 'spring-2023-to-spring-2026')).toMatchObject({ credits: 138, forBatch: true });
    expect(degreeRequirement(cse, 'summer-2026-onwards')).toMatchObject({ credits: 141, forBatch: true });
    expect(degreeRequirement(cse, undefined)).toMatchObject({ credits: 141, forBatch: false });
    expect(degreeRequirement(cse, 'gone')).toMatchObject({ forBatch: false });
  });
});
