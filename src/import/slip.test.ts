import { describe, expect, test } from 'vitest';
import { detectCourses, parseDays, parseTimeRange, readSlip, redact, toLines, type TextItem } from './slip';

/** Builds text items for a synthetic table: each row is cells at fixed x positions. NOT a real UIU slip. */
function table(rows: string[][], xs = [40, 120, 160, 420, 520], startY = 700): TextItem[] {
  const items: TextItem[] = [];
  rows.forEach((cells, r) =>
    cells.forEach((str, c) => {
      // Split each cell into word items, like pdf.js often does.
      let x = xs[c]!;
      for (const word of str.split(' ')) {
        items.push({ str: word, x, y: startY - r * 18 + (c % 2 ? 0.6 : 0), w: word.length * 5, h: 9, page: 1 });
        x += word.length * 5 + 2.5;
      }
    }),
  );
  return items;
}

describe('slip reading (generic, synthetic data)', () => {
  test('groups items into lines and cells', () => {
    const lines = toLines(table([['CSE 1111', 'A', 'Structured Programming Language', 'Sat Tue', '08:30 AM - 09:50 AM']]));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.cells).toEqual(['CSE 1111', 'A', 'Structured Programming Language', 'Sat Tue', '08:30 AM - 09:50 AM']);
  });

  test('student IDs, phone numbers and emails are removed before parsing', () => {
    expect(redact('ID: 011221123 Name')).toBe('ID: [number] Name');
    expect(redact('Phone 01712-345678')).toBe('Phone [number]');
    expect(redact('student@bscse.uiu.ac.bd')).toBe('[email]');
    expect(redact('CSE 1111 Sec A 08:30 - 09:50')).toBe('CSE 1111 Sec A 08:30 - 09:50');
    const items = table([
      ['Student ID', '011221123'],
      ['CSE 1111', 'A', 'Structured Programming Language', 'Sat Tue', '08:30 AM - 09:50 AM'],
    ]);
    const found = readSlip(items);
    expect(JSON.stringify(found)).not.toContain('011221123');
  });

  test('times and days', () => {
    expect(parseTimeRange('08:30 AM - 09:50 AM')).toEqual({ start: '08:30', end: '09:50' });
    expect(parseTimeRange('1:51 PM – 3:10 PM')).toEqual({ start: '13:51', end: '15:10' });
    expect(parseTimeRange('11:11 - 1:50')).toEqual({ start: '11:11', end: '13:50' });
    expect(parseTimeRange('12:31 PM to 01:50 PM')).toEqual({ start: '12:31', end: '13:50' });
    expect(parseTimeRange('no time')).toBeUndefined();
    expect(parseDays('Sat Tue')).toEqual(['SAT', 'TUE']);
    expect(parseDays('Sunday, Wednesday')).toEqual(['SUN', 'WED']);
  });

  test('detects course rows, merges a course split over two lines, flags what is missing', () => {
    const found = readSlip(
      table([
        ['Course', 'Sec', 'Title', 'Day', 'Time'],
        ['CSE 1111', 'A', 'Structured Programming Language', 'Sat', '08:30 AM - 09:50 AM'],
        ['CSE 1111', 'A', 'Structured Programming Language', 'Tue', '08:30 AM - 09:50 AM'],
        ['CSE1112', 'A', 'Structured Programming Language Laboratory', 'Thu', '11:11 AM - 01:50 PM'],
        ['MATH 1151', 'B', 'Fundamental Calculus'],
      ]),
    );
    expect(found).toEqual([
      { code: 'CSE 1111', section: 'A', title: 'Structured Programming Language', kind: 'theory', days: ['SAT', 'TUE'], start: '08:30', end: '09:50', missing: [] },
      { code: 'CSE 1112', section: 'A', title: 'Structured Programming Language Laboratory', kind: 'lab', days: ['THU'], start: '11:11', end: '13:50', missing: [] },
      { code: 'MATH 1151', section: 'B', title: 'Fundamental Calculus', kind: 'theory', days: [], start: undefined, end: undefined, missing: ['days', 'time'] },
    ]);
  });

  test('"Section: B" style and lines without a course are handled', () => {
    const lines = toLines(table([['Registration slip', 'Fall 2026'], ['EEE 2101', 'Section: C', 'Electrical Circuits']], [40, 120, 220]));
    expect(detectCourses(lines)).toMatchObject([{ code: 'EEE 2101', section: 'C', title: 'Electrical Circuits', missing: ['days', 'time'] }]);
  });
});
