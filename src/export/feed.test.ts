import { describe, expect, test } from 'vitest';
import { CAL, course } from '../engine/test-helpers';
import { buildFeed, feedTrimester } from './feed';

const now = new Date('2026-10-29T00:00:00Z');
const setting = (key: string, value: unknown) => ({ tbl: 'settings', data: { key, value } });

describe('calendar feed', () => {
  test('builds the active trimester from synced records, with the student’s reminders and layers', () => {
    const c = course({ id: 'cse', days: ['SAT', 'TUE'] });
    const other = { ...course({ id: 'old', days: ['SUN'] }), code: 'OLD 101', trimesterId: 'uiu-999' };
    const ics = buildFeed({
      records: [
        { tbl: 'courses', data: c },
        { tbl: 'courses', data: other },
        { tbl: 'tasks', data: { id: 'tk', title: 'Lab report', due: '2026-11-10', dueTime: '23:00', done: false } },
        setting('activeTrimester', CAL.trimesterId),
        setting('reminders', { class: [30], task: [], assessment: [], event: [], deadline: [], official: [] }),
      ],
      calendars: [CAL],
      defaultTrimesterId: 'x',
      trimesterName: () => 'Fall 2026',
      now,
    });
    expect(ics).toContain('X-WR-CALNAME:রুটিন Fall 2026');
    expect(ics).toContain(c.code);
    expect(ics).not.toContain('OLD 101');
    expect(ics).toContain('Lab report');
    expect(ics.match(/TRIGGER:[^\r]+/g)).toEqual(['TRIGGER:-PT30M']);
  });
  test('the student’s own events get the "Your events" reminders', () => {
    const ev = { id: 'ev1', title: 'Club meeting', date: '2026-11-12', allDay: false, start: '16:00', end: '17:00', categoryId: 'club' };
    const ics = buildFeed({
      records: [{ tbl: 'events', data: ev }, setting('activeTrimester', CAL.trimesterId), setting('reminders', { class: [], task: [], assessment: [], event: [15], deadline: [], official: [] })],
      calendars: [CAL],
      defaultTrimesterId: 'x',
      now,
    });
    expect(ics).toContain('Club meeting');
    expect(ics.match(/TRIGGER:[^\r]+/g)).toEqual(['TRIGGER:-PT15M']);
  });
  test('hidden tasks layer and a missing calendar both give a valid, quieter feed', () => {
    const records = [{ tbl: 'tasks', data: { id: 'tk', title: 'Lab report', due: '2026-11-10', done: false } }, setting('showTasks', false), setting('activeTrimester', CAL.trimesterId)];
    expect(buildFeed({ records, calendars: [CAL], defaultTrimesterId: 'x', now })).not.toContain('Lab report');
    const empty = buildFeed({ records: [], calendars: [], defaultTrimesterId: 'x', now });
    expect(empty).toMatch(/^BEGIN:VCALENDAR[\s\S]*END:VCALENDAR\r\n$/);
    expect(feedTrimester([], 'uiu-263')).toBe('uiu-263');
  });
});
