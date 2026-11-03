import { rrulestr } from 'rrule';
import { describe, expect, test } from 'vitest';
import { buildAgenda } from '../engine/agenda';
import { editClass } from '../engine/edits';
import { DEFAULT_EVENT_TYPES } from '../engine/eventTypes';
import { generateCourse } from '../engine/schedule';
import { CAL, course, seqId } from '../engine/test-helpers';
import type { Course } from '../engine/types';
import { buildCsv, csvCell } from './csv';
import { buildIcs, escapeText, fold } from './ics';

function unfold(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n');
}

function vevents(ics: string): string[][] {
  const out: string[][] = [];
  let cur: string[] | null = null;
  for (const l of unfold(ics)) {
    if (l === 'BEGIN:VEVENT') cur = [];
    else if (l === 'END:VEVENT') {
      out.push(cur!);
      cur = null;
    } else cur?.push(l);
  }
  return out;
}

/** Expands a VEVENT's dates with the rrule library, the way a calendar app would. */
function expandDates(ev: string[]): string[] {
  const dt = ev.find((l) => l.startsWith('DTSTART'))!.split(':')[1]!;
  const rule = ev.filter((l) => /^(RRULE|EXDATE|RDATE)/.test(l)).map((l) => l.replace(/;TZID=[^:]+/, ''));
  if (!rule.length) return [`${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`];
  const set = rrulestr([`DTSTART:${dt}Z`, ...rule.map((l) => l.replace(/(\d{8}T\d{6})(?=,|$)/g, '$1Z'))].join('\n'), { forceset: true });
  return set.all().map((d) => d.toISOString().slice(0, 10));
}

function icsFor(courses: Course[]) {
  const occurrences = courses.flatMap((c) => generateCourse(c, CAL).occurrences);
  const items = buildAgenda({ calendar: CAL, courses, occurrences, assessments: [], events: [], tasks: [] }, CAL.classesStart, CAL.classesEnd).filter((i) => i.kind === 'class');
  return { occurrences, ics: buildIcs({ calendar: CAL, courses, types: DEFAULT_EVENT_TYPES, items, showRoom: true, showTeacher: false, now: new Date('2026-10-29T00:00:00Z') }) };
}

describe('.ics export', () => {
  test('a session becomes one RRULE series whose expansion equals the engine’s dates', () => {
    const c = course({ id: 'cse', days: ['SAT', 'TUE'] });
    const { occurrences, ics } = icsFor([c]);
    const evs = vevents(ics);
    expect(evs).toHaveLength(1);
    const ev = evs[0]!;
    expect(ev.some((l) => l.startsWith('RRULE:FREQ=WEEKLY;WKST=SA;BYDAY=SA,TU;UNTIL='))).toBe(true);
    expect(ev.some((l) => l.startsWith('EXDATE;TZID=Asia/Dhaka:20261107T083000'))).toBe(true);
    expect(ev.some((l) => l.startsWith('RDATE;TZID=Asia/Dhaka:20261105T083000'))).toBe(true);
    expect(expandDates(ev)).toEqual(occurrences.map((o) => o.date));
  });

  test('all four tracks of the old site round-trip exactly (48 classes)', () => {
    const cs = (['SAT', 'SUN', 'TUE', 'WED'] as const).map((d) => course({ id: d, days: [d] }));
    const { occurrences, ics } = icsFor(cs);
    const all = vevents(ics).flatMap(expandDates).sort();
    expect(all).toEqual(occurrences.map((o) => o.date).sort());
    expect(all).toHaveLength(48);
  });

  test('a moved class is excluded from the series and exported on its own', () => {
    const c0 = course({ id: 'cse', days: ['SAT', 'TUE'] });
    const occ = generateCourse(c0, CAL).occurrences.find((o) => o.date === '2026-11-03')!;
    const c = editClass(c0, occ, { toDate: '2026-11-04', start: '14:00', end: '15:20' }, 'one', { classesStart: CAL.classesStart, newId: seqId });
    const { occurrences, ics } = icsFor([c]);
    const evs = vevents(ics);
    expect(evs).toHaveLength(2);
    expect(evs.flatMap(expandDates).sort()).toEqual(occurrences.map((o) => o.date).sort());
    expect(ics).toContain('DTSTART;TZID=Asia/Dhaka:20261104T140000');
  });

  test('reminders add alarms to class series and dated items, but not to done items', () => {
    const c = course({ id: 'cse', days: ['SAT', 'TUE'] });
    const occurrences = generateCourse(c, CAL).occurrences;
    const tasks = [
      { id: 'tk1', title: 'Lab report', due: '2026-11-10', dueTime: '23:00', done: false, updatedAt: '' },
      { id: 'tk2', title: 'Old essay', due: '2026-11-11', done: true, updatedAt: '' },
    ];
    const items = buildAgenda({ calendar: CAL, courses: [c], occurrences, assessments: [], events: [], tasks: tasks as never }, CAL.classesStart, CAL.classesEnd);
    const ics = buildIcs({ calendar: CAL, courses: [c], types: DEFAULT_EVENT_TYPES, items, showRoom: false, showTeacher: false, reminders: { class: [15], assessment: [], task: [1440, 60], event: [], deadline: [], official: [] } });
    const evs = vevents(ics);
    const series = evs.find((e) => e.includes('CATEGORIES:Class'))!;
    expect(series.filter((l) => l.startsWith('TRIGGER'))).toEqual(['TRIGGER:-PT15M']);
    const task = evs.find((e) => e.some((l) => l.includes('Lab report')))!;
    expect(task.filter((l) => l.startsWith('TRIGGER'))).toEqual(['TRIGGER:-P1D', 'TRIGGER:-PT1H']);
    expect(evs.find((e) => e.some((l) => l.includes('Old essay')))!.some((l) => l.startsWith('TRIGGER'))).toBe(false);
    expect(buildIcs({ calendar: CAL, courses: [c], types: DEFAULT_EVENT_TYPES, items, showRoom: false, showTeacher: false })).not.toContain('VALARM');
  });

  test('text escaping and line folding', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    expect(escapeText('a\rb\r\nc')).toBe('a\\nb\\nc');
    const long = 'SUMMARY:' + 'রুটিন '.repeat(20);
    const folded = fold(long);
    for (const line of folded.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(long);
  });
});

describe('CSV export', () => {
  test('quotes and defuses formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('plain')).toBe('plain');
  });

  test('builds rows with optional room/teacher columns', () => {
    const c = course({ id: 'cse', days: ['SAT'], teacher: 'Dr. X' });
    const occurrences = generateCourse(c, CAL).occurrences.slice(0, 2);
    const items = buildAgenda({ calendar: CAL, courses: [c], occurrences, assessments: [], events: [], tasks: [] }, '2026-10-27', '2026-11-08').filter((i) => i.kind === 'class');
    const csv = buildCsv(items, { courses: [c], categories: [], types: DEFAULT_EVENT_TYPES, showRoom: true, showTeacher: true });
    const lines = csv.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe('Date,Day,Start,End,Type,Course,Title,Room,Teacher,Category,Done');
    expect(lines[1]).toBe('2026-10-31,Sat,08:30,09:50,Class,CSE 1111,Structured Programming Language,301,Dr. X,,');
  });
});
