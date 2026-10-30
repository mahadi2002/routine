import { describe, expect, test } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import { allDepartments, calendarIdFor, codeKey, findCatalogCourse, findDepartment, type Catalog } from './catalog';
import { normalizeStudentId, recentTrimesters, trimesterLabel, validateProfile } from './profile';

const CATALOG = catalogFile as Catalog;

describe('trimester codes', () => {
  test('labels', () => {
    expect(trimesterLabel('263')).toBe('Fall 2026');
    expect(trimesterLabel('221')).toBe('Spring 2022');
    expect(trimesterLabel('242')).toBe('Summer 2024');
    expect(trimesterLabel('264')).toBeUndefined();
    expect(trimesterLabel('2631')).toBeUndefined();
  });
  test('recent trimesters count back across years', () => {
    expect(recentTrimesters('263', 5)).toEqual(['263', '262', '261', '253', '252']);
    expect(recentTrimesters('nope', 3)).toEqual([]);
  });
});

describe('validateProfile', () => {
  const ids = new Set(['cse']);
  const ok = { name: 'Test Student', departmentId: 'cse', studentId: '011 201-234', admitted: '223' };
  test('a complete profile passes; spaces and dashes in the ID are allowed', () => {
    expect(validateProfile(ok, ids)).toEqual({});
    expect(normalizeStudentId(ok.studentId)).toBe('011201234');
  });
  test('every field is required and checked', () => {
    expect(validateProfile({ name: ' ', departmentId: 'x', studentId: '', admitted: '' }, ids)).toEqual({
      name: 'Enter your name.',
      departmentId: 'Choose your department.',
      studentId: 'Enter your student ID.',
      admitted: 'Choose the trimester you were admitted in.',
    });
    expect(validateProfile({ ...ok, studentId: '12ab' }, ids).studentId).toBe('A student ID is 6 to 12 digits.');
    expect(validateProfile({ ...ok, name: 'x'.repeat(81) }, ids).name).toBe('Use at most 80 characters.');
  });
});

describe('catalog', () => {
  test('department calendars map to trimester ids', () => {
    expect(calendarIdFor({ calendar: 'undergraduate' }, '263')).toBe('uiu-263');
    expect(calendarIdFor({ calendar: 'pharmacy' }, '263')).toBe('uiu-263-pharmacy');
  });
  test('course codes match without spaces or case', () => {
    const cse = findDepartment(CATALOG, 'cse');
    expect(codeKey('cse 3421')).toBe('CSE3421');
    expect(findCatalogCourse(cse, 'cse3421')?.title).toBe('Software Engineering');
    expect(findCatalogCourse(cse, 'CSE 9999')).toBeUndefined();
  });
  test('the bundled catalog is well-formed', () => {
    const depts = allDepartments(CATALOG);
    expect(depts.length).toBeGreaterThan(0);
    expect(new Set(depts.map((d) => d.id)).size).toBe(depts.length);
    for (const d of depts) {
      expect(d.calendar).toMatch(/^[a-z-]+$/);
      const codes = d.courses.map((c) => codeKey(c.code));
      expect(new Set(codes).size, `${d.id} has duplicate course codes`).toBe(codes.length);
      for (const c of d.courses) {
        expect(c.code).toMatch(/^[A-Z]{2,5} \d{4}[A-Z]?$/);
        expect(c.title.trim()).not.toBe('');
        expect(['theory', 'lab']).toContain(c.kind);
      }
    }
  });
});
