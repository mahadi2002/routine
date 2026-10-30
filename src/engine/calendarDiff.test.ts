import { describe, expect, test } from 'vitest';
import { calendarUpdate, diffCalendars, weekdayClassCounts } from './calendarDiff';
import { CAL, course } from './test-helpers';
import type { Assessment, CalendarVersion } from './types';

/** The next revision after the bundled calendar. */
const v2: CalendarVersion = {
  ...CAL,
  id: 'uiu-263-next',
  version: CAL.version + 1,
  rules: [
    ...CAL.rules.filter((r) => r.id !== 'm-2026-12-31'),
    { id: 'h-2026-11-10', type: 'HOLIDAY', title: 'Special holiday', start: '2026-11-10' },
    { id: 'm-2027-01-14', type: 'MAKEUP_DAY', date: '2027-01-14', weekday: 'TUE', title: 'Regular Tuesday class' },
  ],
  events: CAL.events.map((e) => (e.id === 'e-inst2' ? { ...e, start: '2026-12-17' } : e)),
};

describe('calendar revisions', () => {
  test('lists added, removed and changed rules and events', () => {
    const changes = diffCalendars(CAL, v2);
    expect(changes.map((c) => `${c.kind}:${c.id}`).sort()).toEqual(['added:h-2026-11-10', 'added:m-2027-01-14', 'changed:e-inst2', 'removed:m-2026-12-31'].sort());
    expect(changes.find((c) => c.id === 'h-2026-11-10')?.text).toBe('Holiday: Special holiday, Tue, 10 Nov');
    expect(changes.find((c) => c.id === 'm-2027-01-14')?.text).toBe('Makeup day: Thu, 14 Jan runs the Tue schedule');
    expect(diffCalendars(CAL, CAL)).toEqual([]);
  });

  test("tells a student which of their classes moved and which assessments now clash", () => {
    const cse = course({ id: 'cse', code: 'CSE 1111', days: ['SAT', 'TUE'] });
    const ct: Assessment = { id: 'ct', courseId: 'cse', type: 'ct', date: '2026-11-10', history: [], createdAt: '', updatedAt: '' };
    const u = calendarUpdate(CAL, v2, [cse], [ct]);
    expect(u).toMatchObject({ from: CAL.version, to: CAL.version + 1 });
    expect(u.classes).toEqual([{ courseId: 'cse', added: ['2027-01-14'], removed: ['2026-11-10', '2026-12-31'] }]);
    expect(u.newConflicts.map((c) => c.message)).toEqual(['Your CT for CSE 1111 is now on a holiday (Special holiday).']);
  });

  test('preview counts classes per weekday (Fall 2026 = 12 each on Sat/Sun/Tue/Wed)', () => {
    expect(weekdayClassCounts(CAL)).toMatchObject({ SAT: 12, SUN: 12, TUE: 12, WED: 12 });
  });
});
