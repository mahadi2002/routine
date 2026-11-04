import { describe, expect, test } from 'vitest';
import { examsToAdd, myExams, parseDate, parseExamRows, parseOfferedRows, parseTime, sectionClashes } from './routines';
import { course } from './test-helpers';

describe('reading what staff paste', () => {
  test('dates and times in the usual forms', () => {
    expect([parseDate('2026-12-06'), parseDate('06/12/2026'), parseDate('6-12-2026'), parseDate('31/13/2026'), parseDate('Dec 6')]).toEqual(['2026-12-06', '2026-12-06', '2026-12-06', null, null]);
    // Days that don't exist are refused, in either form.
    expect([parseDate('31/02/2026'), parseDate('2026-13-45'), parseDate('2026-02-29'), parseDate('29/02/2028')]).toEqual([null, null, null, '2028-02-29']);
    expect([parseTime('9:00'), parseTime('9:00 AM'), parseTime('2:30 pm'), parseTime('12:15 AM'), parseTime('25:00')]).toEqual(['09:00', '09:00', '14:30', '00:15', null]);
  });
  test('the exam routine: commas, tabs or bars; headers skipped; problems named by line; "All" sections', () => {
    const r = parseExamRows('Course, Section, Date, Start, End, Room\nCSE 3421, A, 06/12/2026, 9:00 AM, 11:00 AM, 330\ncse1111\tAll\t2026-12-07\t14:00\t16:00\t\nMATH 1151 | B | someday | 9:00 | 11:00\nEEE 2113, A, 2026-12-08, 11:00, 9:00');
    expect(r.rows).toEqual([
      { code: 'CSE 3421', section: 'A', date: '2026-12-06', start: '09:00', end: '11:00', room: '330' },
      { code: 'CSE 1111', section: '', date: '2026-12-07', start: '14:00', end: '16:00', room: undefined },
    ]);
    expect(r.errors).toEqual(['Line 4: “someday” isn’t a date (use 2026-12-06 or 06/12/2026).', 'Line 5: the end time is before the start.']);
  });
  test('the exam routine: a course and section listed twice is refused, not silently ignored', () => {
    const r = parseExamRows('CSE 3421, A, 2026-12-06, 9:00, 11:00\nCSE 3421, B, 2026-12-06, 9:00, 11:00\nCSE 3421, a, 2026-12-09, 9:00, 11:00\nCSE 1111, All, 2026-12-07, 9:00, 11:00\nCSE 1111, , 2026-12-08, 9:00, 11:00');
    expect(r.rows.map((x) => `${x.code} ${x.section}`)).toEqual(['CSE 3421 A', 'CSE 3421 B', 'CSE 1111 ']);
    expect(r.errors).toEqual(['Line 3: CSE 3421 section A is listed twice.', 'Line 5: CSE 1111 (all sections) is listed twice.']);
  });
  test('offered sections: several sessions, labs by title, duplicates refused', () => {
    const r = parseOfferedRows(
      'CSE 3421, A, Software Engineering, Sat Tue 08:30-09:50 @330, Dr. X\nCSE 3422, A, Software Engineering Laboratory, Wed 2:00 PM-4:30 PM 610\nCSE 3421, B, Software Engineering, Sun+Wed 9:51-11:10 & Thu 11:11-12:30 @301\nCSE 3421, A, Again, Sat 8:30-9:50\nCSE 3423, C, Something, Someday 8:30',
    );
    expect(r.rows.map((x) => [x.code, x.section, x.kind, x.sessions])).toEqual([
      ['CSE 3421', 'A', 'theory', [{ days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }]],
      ['CSE 3422', 'A', 'lab', [{ days: ['WED'], start: '14:00', end: '16:30', room: '610' }]],
      ['CSE 3421', 'B', 'theory', [{ days: ['SUN', 'WED'], start: '09:51', end: '11:10', room: undefined }, { days: ['THU'], start: '11:11', end: '12:30', room: '301' }]],
    ]);
    expect(r.rows[0]!.teacher).toBe('Dr. X');
    expect(r.errors).toEqual(['Line 4: CSE 3421 section A is listed twice.', 'Line 5: “Someday 8:30” isn’t a class time (use Sat Tue 08:30-09:50 @330).']);
  });
});

describe('for the student', () => {
  const se = course({ id: 'c1', code: 'CSE 3421', section: 'A' });
  const sp = course({ id: 'c2', code: 'CSE 1111', section: 'C' });
  const rows = parseExamRows('CSE 3421, B, 2026-12-05, 9:00, 11:00, 401\nCSE 3421, A, 2026-12-06, 9:00, 11:00, 330\nCSE 1111, All, 2026-12-07, 14:00, 16:00').rows;
  test('their own section’s row, or the all-sections row; soonest first', () => {
    const mine = myExams(rows, 'mid', [sp, se]);
    expect(mine.map((x) => [x.course.code, x.date, x.room])).toEqual([
      ['CSE 3421', '2026-12-06', '330'],
      ['CSE 1111', '2026-12-07', undefined],
    ]);
  });
  test('added as their own exams, once: an exam already in their list is skipped', () => {
    const mine = myExams(rows, 'mid', [sp, se]);
    let n = 0;
    const add = examsToAdd(mine, [{ id: 'x', courseId: 'c2', type: 'mid', date: '2026-12-07', history: [], createdAt: '', updatedAt: '' }], () => `n${++n}`, '2026-11-03T00:00:00Z');
    expect(add).toEqual([
      { id: 'n1', courseId: 'c1', type: 'mid', title: 'Mid-term exam', date: '2026-12-06', start: '09:00', end: '11:00', notes: 'Room 330 (official exam routine)', history: [], createdAt: '2026-11-03T00:00:00Z', updatedAt: '2026-11-03T00:00:00Z' },
    ]);
  });
  test('sections that clash are named', () => {
    const r = parseOfferedRows('CSE 3421, A, SE, Sat Tue 08:30-09:50\nCSE 3521, B, DBMS, Tue Thu 09:00-10:20\nMATH 2183, C, Calculus, Sun Wed 08:30-09:50').rows;
    expect(sectionClashes(r)).toEqual(['CSE 3421 (A) (8:30 AM–9:50 AM) and CSE 3521 (B) (9:00 AM–10:20 AM) are both on Tue at the same time.']);
    expect(sectionClashes([r[0]!, r[2]!])).toEqual([]);
  });
});
