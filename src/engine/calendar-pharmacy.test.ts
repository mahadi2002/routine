import { describe, expect, test } from 'vitest';
import pharmacy from '../../data/calendars/uiu-263-pharmacy.json';
import { generateSchedule } from './schedule';
import { course } from './test-helpers';
import type { CalendarVersion } from './types';

/** The B.Pharm Fall 2026 semester, checked against Academic-Calendar_263-BPharm.pdf (Durga Puja: Tue–Wed 20–21 Oct). */
describe('B.Pharm Fall 2026 semester', () => {
  const cal = pharmacy.version as CalendarVersion;
  const tueThu = course({ id: 'ph', code: 'PHR 1101', title: 'TEST pharmacy course', days: ['TUE', 'WED', 'THU'] });
  const dates = new Set(generateSchedule([tueThu], cal).occurrences.map((o) => o.date));

  test('Durga Puja closes Tue 20 and Wed 21 Oct only; Thu 22 Oct has classes', () => {
    expect(dates.has('2026-10-20')).toBe(false);
    expect(dates.has('2026-10-21')).toBe(false);
    expect(dates.has('2026-10-22')).toBe(true);
  });
});
