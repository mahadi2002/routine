import { describe, expect, test } from 'vitest';
import { routineSheet, weekSheet } from './routineSheet';
import type { Course, Session } from './types';

const course = (id: string, code: string, sessions: Omit<Session, 'id'>[], extra: Partial<Course> = {}) => ({
  id,
  code,
  section: 'A',
  sessions: sessions.map((s, i) => ({ id: `${id}-${i}`, ...s })),
  ...extra,
});

describe('routine sheet', () => {
  const sheet = routineSheet([
    course('c1', 'CSE 1111', [{ days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }]),
    course('c2', 'CSE 1112', [{ days: ['THU'], start: '11:11', end: '13:50', room: '' }]),
    course('c3', 'MATH 1151', [{ days: ['SUN', 'WED'], start: '10:00', end: '11:00', room: '' }]),
  ]);

  test('Saturday-first days without Friday; only used slots; odd times get their own row', () => {
    expect(sheet.days).toEqual(['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU']);
    expect(sheet.slots.map((s) => s.start)).toEqual(['08:30', '09:51', '11:11', '12:31']);
  });

  test('each class sits in the slot it starts in; a lab covers two rows', () => {
    expect(sheet.cells[0]![0]).toMatchObject({ code: 'CSE 1111', room: '330', rows: 1 });
    expect(sheet.cells[3]![0]).toMatchObject({ code: 'CSE 1111' });
    expect(sheet.cells[5]![2]).toMatchObject({ code: 'CSE 1112', rows: 2 });
    expect(sheet.cells[5]![3]).toBeNull();
  });

  test('a class at an unusual time overlaps the usual slot it falls in', () => {
    // 10:00–11:00 overlaps the 09:51–11:10 slot, so it sits there.
    expect(sheet.cells[1]![1]).toMatchObject({ code: 'MATH 1151', start: '10:00' });
  });

  test('hidden courses are left out; Friday appears only with a Friday class', () => {
    const s = routineSheet([course('c1', 'X', [{ days: ['FRI'], start: '08:30', end: '09:50', room: '' }], { hidden: true })]);
    expect(s.days).not.toContain('FRI');
    expect(s.slots).toEqual([]);
    expect(routineSheet([course('c1', 'X', [{ days: ['FRI'], start: '08:30', end: '09:50', room: '' }])]).days).toContain('FRI');
  });
});

describe('a dated week', () => {
  const courses = new Map([['c1', { code: 'CSE 1111', section: 'A' }]]);
  const occ = (date: string, extra: object = {}) => ({ key: `c1|${date}`, courseId: 'c1', date, baseDate: date, start: '08:30', end: '09:50', track: 'SAT', classNo: 1, trackNo: 1, isMakeup: false, ...extra }) as never;
  test('only the classes that happen that week, on their dates; Friday only when used', () => {
    const dates = ['2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
    const s = weekSheet(dates, [occ('2026-10-31'), occ('2026-11-03', { room: '330' }), occ('2026-12-01')], courses);
    expect(s.columns).toEqual(dates.slice(0, 6));
    expect(s.cells[0]![0]).toMatchObject({ code: 'CSE 1111' });
    expect(s.cells[3]![0]).toMatchObject({ room: '330' });
    expect(s.cells[1]![0]).toBeNull();
    expect(weekSheet(dates, [occ('2026-11-06', { isMakeup: true })], courses).columns).toContain('2026-11-06');
  });
});
