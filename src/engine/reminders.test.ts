import { describe, expect, test } from 'vitest';
import { DEFAULT_REMINDERS, reminderLabel, reminderPrefs, triggers } from './reminders';

describe('reminders', () => {
  test('minutes before become RFC 5545 triggers; all-day items get the evening before or the morning of', () => {
    expect(triggers([15, 60, 1440, 0], false)).toEqual(['-PT15M', '-PT1H', '-P1D', 'PT0M']);
    expect(triggers([1440, 60], true)).toEqual(['-PT4H', 'PT8H']);
    expect(triggers([1440, 2880], true)).toEqual(['-PT4H', '-P1DT4H']);
  });
  test('labels read naturally', () => {
    expect(reminderLabel(0)).toBe('At the time');
    expect(reminderLabel(15)).toBe('15 min before');
    expect(reminderLabel(60)).toBe('1 hour before');
    expect(reminderLabel(180)).toBe('3 hours before');
    expect(reminderLabel(1440)).toBe('1 day before');
  });
  test('stored prefs keep only known choices and fill gaps with the defaults', () => {
    expect(reminderPrefs(undefined)).toEqual(DEFAULT_REMINDERS);
    expect(reminderPrefs({ class: [15, 999, 30], task: [] })).toEqual({ ...DEFAULT_REMINDERS, class: [30, 15], task: [] });
  });
});
