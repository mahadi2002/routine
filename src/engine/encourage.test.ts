import { describe, expect, test } from 'vitest';
import uiu263 from '../../data/calendars/uiu-263.json';
import { greeting, onTimeStreak, ordinal, rewardMessage, seedOf, termGlance, termWeek, timingOf } from './encourage';
import type { CalendarFile } from './types';

const V = (uiu263 as CalendarFile).version;

describe('greeting and ordinals', () => {
  test('time of day', () => {
    expect(greeting('06:00')).toBe('Good morning');
    expect(greeting('11:59')).toBe('Good morning');
    expect(greeting('12:00')).toBe('Good afternoon');
    expect(greeting('16:59')).toBe('Good afternoon');
    expect(greeting('17:00')).toBe('Good evening');
  });
  test('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd']);
  });
});

describe('term week and glance', () => {
  test('weeks start on Saturday; outside the term there is no week', () => {
    // Fall 2026 classes start Tue 27 Oct; that week began Sat 24 Oct.
    expect(termWeek(V, '2026-10-27')).toEqual({ week: 1, of: 13 });
    expect(termWeek(V, '2026-10-31')?.week).toBe(2);
    expect(termWeek(V, '2026-10-26')).toBeUndefined();
    expect(termWeek(V, '2027-01-21')).toBeUndefined();
  });
  test('the Fall 2026 term in a few facts', () => {
    const g = termGlance(V);
    expect(g).toMatchObject({ classesStart: '2026-10-27', classesEnd: '2027-01-20', weeks: 13 });
    expect(g.mid).toEqual({ start: '2026-12-05', end: '2026-12-12' });
    expect(g.final?.start).toBe('2027-01-25');
    expect(g.holidays).toBeGreaterThan(0);
  });
});

describe('rewards', () => {
  test('timing', () => {
    expect(timingOf('2026-11-10', '2026-11-08')).toBe('early');
    expect(timingOf('2026-11-10', '2026-11-10')).toBe('onTime');
    expect(timingOf('2026-11-10', '2026-11-11')).toBe('late');
    expect(timingOf(undefined, '2026-11-11')).toBe('undated');
  });
  test('the on-time streak counts back from the latest; undated work is ignored; late work breaks it', () => {
    expect(
      onTimeStreak([
        { due: '2026-11-01', doneOn: '2026-11-02' }, // late, earlier
        { due: '2026-11-05', doneOn: '2026-11-04' },
        { doneOn: '2026-11-06' },
        { due: '2026-11-08', doneOn: '2026-11-08' },
        { due: '2026-11-12', doneOn: '2026-11-09' },
      ]),
    ).toBe(3);
    expect(onTimeStreak([{ due: '2026-11-01', doneOn: '2026-11-03' }])).toBe(0);
    expect(onTimeStreak([])).toBe(0);
  });
  test('messages are warm, name the work, and mention a streak of three or more', () => {
    const early = rewardMessage('CT 2 for CSE 3421', '2026-11-10', '2026-11-08', 1, 0);
    expect(early).toContain('CT 2 for CSE 3421');
    expect(early).toContain('2 days early');
    expect(rewardMessage('Assignment', '2026-11-10', '2026-11-09', 1, 0)).toContain('a day early');
    expect(rewardMessage('Lab report', '2026-11-10', '2026-11-10', 4, 1)).toMatch(/That is 4 on time in a row\.$/);
    expect(rewardMessage('Lab report', '2026-11-10', '2026-11-12', 4, 0)).not.toContain('in a row');
    for (let seed = 0; seed < 6; seed++) expect(rewardMessage('X', undefined, '2026-11-10', 0, seed)).toMatch(/^X, /);
  });
  test('a stable seed per id', () => {
    expect(seedOf('task-1')).toBe(seedOf('task-1'));
    expect(seedOf('task-1')).not.toBe(seedOf('task-2'));
  });
});
