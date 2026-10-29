import { describe, expect, test } from 'vitest';
import oldSite from './__fixtures__/old-site-all-classes.json';
import { validateCalendar } from './calendar';
import { weekdayOf } from './dates';
import { expandWeekly, generateCourse, generateSchedule } from './schedule';
import { CAL, UIU_263, course } from './test-helpers';
import type { CalendarVersion, Weekday } from './types';

describe('Fall 2026 (263) reproduces the old site exactly', () => {
  // The old site numbers classes per weekday track. One course per track gives the same numbering.
  const tracks: Weekday[] = ['SAT', 'SUN', 'TUE', 'WED'];
  const courses = tracks.map((d) => course({ id: d, days: [d] }));
  const { occurrences } = generateSchedule(courses, CAL);
  const ours = occurrences.map((o) => ({
    dateStr: o.date,
    dayName: weekdayOf(o.date),
    track: o.track,
    classNo: o.trackNo,
    isMakeup: o.isMakeup,
  }));

  test('the calendar data file is valid', () => {
    expect(validateCalendar(UIU_263)).toEqual([]);
  });

  test('48 classes: 43 regular + 5 Thursday makeups', () => {
    expect(ours).toHaveLength(48);
    expect(ours.filter((o) => !o.isMakeup)).toHaveLength(43);
    const makeups = ours.filter((o) => o.isMakeup);
    expect(makeups).toHaveLength(5);
    expect(makeups.every((o) => o.dayName === 'THU')).toBe(true);
  });

  test('every date, track and per-track class number matches ALL_CLASSES', () => {
    expect(ours).toEqual(oldSite.classes);
  });

  test('a Sat+Tue course gets both tracks (24 classes) with continuous numbering', () => {
    const { occurrences: occ } = generateCourse(course({ days: ['SAT', 'TUE'] }), CAL);
    expect(occ).toHaveLength(24);
    expect(occ.map((o) => o.classNo)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(occ[0]).toMatchObject({ date: '2026-10-27', track: 'TUE', trackNo: 1 });
  });
});

describe('official rules', () => {
  const base: CalendarVersion = { ...CAL, rules: [], events: [] };

  test('weekly expansion uses RRULE and respects bounds', () => {
    expect(expandWeekly(['SAT', 'TUE'], '2026-10-27', '2026-11-07')).toEqual([
      '2026-10-27',
      '2026-10-31',
      '2026-11-03',
      '2026-11-07',
    ]);
    expect(expandWeekly([], '2026-10-27', '2026-11-07')).toEqual([]);
  });

  test('holidays, breaks, suspensions and exam windows remove classes and are reported', () => {
    const cal: CalendarVersion = {
      ...base,
      rules: [
        { id: 'h', type: 'HOLIDAY', title: 'Victory Day', start: '2026-12-16' },
        { id: 'b', type: 'BREAK', title: 'Break', start: '2026-11-04', end: '2026-11-11' },
      ],
    };
    const s = generateCourse(course({ days: ['WED'] }), cal);
    const dates = s.occurrences.map((o) => o.date);
    expect(dates).not.toContain('2026-12-16');
    expect(dates).not.toContain('2026-11-04');
    expect(dates).not.toContain('2026-11-11');
    expect(s.removed.map((r) => [r.date, r.ruleId])).toEqual([
      ['2026-11-04', 'b'],
      ['2026-11-11', 'b'],
      ['2026-12-16', 'h'],
    ]);
  });

  test('a makeup day copies only the matching weekday sessions', () => {
    const cal: CalendarVersion = { ...base, rules: [{ id: 'm', type: 'MAKEUP_DAY', date: '2026-11-05', weekday: 'SAT' }] };
    const sat = generateCourse(course({ id: 'a', days: ['SAT', 'TUE'] }), cal).occurrences;
    const sun = generateCourse(course({ id: 'b', days: ['SUN', 'WED'] }), cal).occurrences;
    expect(sat.find((o) => o.date === '2026-11-05')).toMatchObject({ isMakeup: true, makeupFor: 'SAT', track: 'SAT', start: '08:30' });
    expect(sun.find((o) => o.date === '2026-11-05')).toBeUndefined();
  });

  test('a makeup day replaces that date’s own weekday classes', () => {
    const thu = generateCourse(course({ id: 'lab', days: ['THU'] }), CAL);
    expect(thu.occurrences.map((o) => o.date)).not.toContain('2026-11-05');
    expect(thu.removed.find((r) => r.date === '2026-11-05')?.ruleId).toBe('m-2026-11-05');
  });

  test('a makeup outside a session’s active range is ignored', () => {
    const cal: CalendarVersion = { ...base, rules: [{ id: 'm', type: 'MAKEUP_DAY', date: '2026-11-05', weekday: 'SAT' }] };
    const c = course({ sessions: [{ id: 's', days: ['SAT'], start: '08:30', end: '09:50', from: '2026-11-10' }] });
    expect(generateCourse(c, cal).occurrences.some((o) => o.date === '2026-11-05')).toBe(false);
  });

  test('MOVE_COURSE moves one course (matched by code and section) only', () => {
    const cal: CalendarVersion = {
      ...base,
      rules: [{ id: 'mv', type: 'MOVE_COURSE', courseCode: 'cse1111', section: 'a', from: '2026-11-03', to: '2026-11-06', start: '14:00', end: '15:20' }],
    };
    const hit = generateCourse(course({ days: ['TUE'] }), cal).occurrences;
    const other = generateCourse(course({ days: ['TUE'], section: 'B' }), cal).occurrences;
    expect(hit.find((o) => o.date === '2026-11-06')).toMatchObject({ movedFrom: '2026-11-03', movedBy: 'official', start: '14:00', track: 'TUE' });
    expect(hit.some((o) => o.date === '2026-11-03')).toBe(false);
    expect(other.some((o) => o.date === '2026-11-03')).toBe(true);
  });

  test('student data keys are (courseId, date)', () => {
    const { occurrences } = generateCourse(course({ id: 'cse', days: ['SAT'] }), CAL);
    expect(occurrences[0]!.key).toBe('cse|2026-10-31');
  });

  test('regenerating after a calendar revision keeps keys of unaffected classes', () => {
    const c = course({ id: 'x', days: ['SAT', 'TUE'] });
    const before = new Set(generateCourse(c, CAL).occurrences.map((o) => o.key));
    const revised: CalendarVersion = {
      ...CAL,
      version: 2,
      rules: [...CAL.rules, { id: 'h2', type: 'HOLIDAY', title: 'New holiday', start: '2026-11-03' }],
    };
    const after = generateCourse(c, revised).occurrences.map((o) => o.key);
    expect(after).not.toContain('x|2026-11-03');
    expect(after.every((k) => before.has(k))).toBe(true);
  });
});
