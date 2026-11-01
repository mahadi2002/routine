import { describe, expect, test } from 'vitest';
import { hmToMinutes } from './dates';
import { DAY_PAIRS, LAB_SLOTS, sameDays, sameSlot, THEORY_SLOTS } from './slots';

describe('UIU slots', () => {
  test('theory slots follow one another a minute apart', () => {
    expect(THEORY_SLOTS[0]).toEqual({ start: '08:30', end: '09:50' });
    for (const [i, s] of THEORY_SLOTS.entries()) {
      expect(hmToMinutes(s.end) - hmToMinutes(s.start)).toBeGreaterThanOrEqual(79);
      if (i) expect(hmToMinutes(s.start) - hmToMinutes(THEORY_SLOTS[i - 1]!.end)).toBe(1);
    }
  });
  test('labs take two theory slots', () => {
    expect(LAB_SLOTS).toEqual([
      { start: '08:30', end: '11:10' },
      { start: '11:11', end: '13:50' },
      { start: '13:51', end: '16:30' },
    ]);
  });
  test('day pairs and comparisons', () => {
    expect(DAY_PAIRS.map((p) => p.join('+'))).toEqual(['SAT+TUE', 'SUN+WED', 'MON+THU']);
    expect(sameDays(['TUE', 'SAT'], ['SAT', 'TUE'])).toBe(true);
    expect(sameDays(['SAT'], ['SAT', 'TUE'])).toBe(false);
    expect(sameSlot({ start: '08:30', end: '09:50' }, THEORY_SLOTS[0]!)).toBe(true);
  });
});
