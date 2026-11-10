import { describe, expect, test } from 'vitest';
import { applyFilter, applyLayers, buildAgenda, eventDates, search, spreadMultiDay, type ExportFilter } from './agenda';
import { attendanceStats } from './attendance';
import { PALETTE, colorOwner, contrastRatio, duplicateColors, lighten, nextFreeColor, textOn } from './colors';
import { classClashes, detectConflicts } from './conflicts';
import { addDays, formatTime, isISODate, startOfWeek, todayInDhaka, weekdayOf } from './dates';
import { DEFAULT_EVENT_TYPES } from './eventTypes';
import { suggestTheoryLink } from './linking';
import { generateCourse } from './schedule';
import { CAL, course } from './test-helpers';
import type { Assessment, ClassLog } from './types';

const assess = (p: Partial<Assessment> & Pick<Assessment, 'id' | 'courseId' | 'type' | 'date'>): Assessment => ({
  history: [],
  createdAt: '',
  updatedAt: '',
  ...p,
});

describe('dates', () => {
  test('helpers are time-zone proof', () => {
    expect(weekdayOf('2026-10-27')).toBe('TUE');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(startOfWeek('2026-10-27')).toBe('2026-10-24');
    expect(isISODate('2026-02-30')).toBe(false);
    expect(formatTime('13:05')).toBe('1:05 PM');
    // 20:00 UTC is already the next day in Dhaka (UTC+6).
    expect(todayInDhaka(new Date('2026-10-29T20:00:00Z'))).toBe('2026-10-30');
  });
});

describe('conflicts', () => {
  const cse = course({ id: 'cse', code: 'CSE 1111', days: ['SAT', 'TUE'] });
  const lab = course({ id: 'lab', code: 'CSE 1112', kind: 'lab', days: ['THU'] });
  const eee = course({ id: 'eee', code: 'EEE 2101', days: ['SUN', 'WED'] });

  test('assessment on a holiday', () => {
    const c = detectConflicts(CAL, [cse], [assess({ id: 'a', courseId: 'cse', type: 'ct', date: '2026-12-16' })]);
    expect(c).toHaveLength(1);
    expect(c[0]!.message).toBe('Your CT for CSE 1111 is now on a holiday (Victory Day).');
  });

  test('mid or final outside its exam window; lab finals are not checked', () => {
    const c = detectConflicts(CAL, [cse, lab], [
      assess({ id: 'm1', courseId: 'cse', type: 'mid', date: '2026-12-20' }),
      assess({ id: 'm2', courseId: 'cse', type: 'mid', date: '2026-12-06' }),
      assess({ id: 'f1', courseId: 'cse', type: 'final', date: '2027-01-26' }),
      assess({ id: 'lf', courseId: 'lab', type: 'final', date: '2027-01-14' }),
    ]);
    expect(c.map((x) => x.id)).toEqual(['window:m1']);
  });

  test('overlapping exams; non-overlapping times are fine; done items are ignored', () => {
    const c = detectConflicts(CAL, [cse, eee], [
      assess({ id: 'a', courseId: 'cse', type: 'mid', date: '2026-12-07', start: '09:00', end: '11:00' }),
      assess({ id: 'b', courseId: 'eee', type: 'mid', date: '2026-12-07', start: '10:00', end: '12:00' }),
      assess({ id: 'c', courseId: 'eee', type: 'ct', date: '2026-12-07', start: '14:00', end: '15:00' }),
      assess({ id: 'd', courseId: 'cse', type: 'ct', date: '2026-12-08', done: true }),
      assess({ id: 'e', courseId: 'eee', type: 'ct', date: '2026-12-08' }),
    ]);
    expect(c.map((x) => x.id)).toEqual(['overlap:a:b']);
    expect(c[0]!.message).toContain('overlap');
  });
});

describe('class clashes', () => {
  const at = (id: string, code: string, days: ('SAT' | 'SUN' | 'TUE' | 'WED')[], start: string, end: string) =>
    course({ id, code, sessions: [{ id: `${id}-s`, days, start, end }] });
  test('two courses on the same day at overlapping times clash, once per pair', () => {
    const out = classClashes([at('a', 'CSE 1111', ['SAT', 'TUE'], '08:30', '09:50'), at('b', 'TST 2002', ['SAT', 'TUE'], '09:00', '10:20')]);
    expect(out).toHaveLength(1);
    expect(out[0]!.message).toBe('CSE 1111 (8:30 AM–9:50 AM) and TST 2002 (9:00 AM–10:20 AM) are both on Sat at the same time.');
  });
  test('back-to-back classes, other days and courses with no fixed slot do not clash', () => {
    expect(classClashes([at('a', 'A 1', ['SAT'], '08:30', '09:50'), at('b', 'B 1', ['SAT'], '09:50', '11:10')])).toEqual([]);
    expect(classClashes([at('a', 'A 1', ['SAT'], '08:30', '09:50'), at('b', 'B 1', ['SUN'], '08:30', '09:50')])).toEqual([]);
    expect(classClashes([at('a', 'A 1', ['SAT'], '08:30', '09:50'), { ...at('b', 'FYDP', ['SAT'], '08:30', '09:50'), noFixedSlot: true }])).toEqual([]);
  });
});

describe('attendance', () => {
  const c = course({ id: 'cse', days: ['SAT', 'TUE'] });
  const occ = generateCourse(c, CAL).occurrences; // 24 classes
  const logs = (statuses: ('present' | 'absent')[]) =>
    new Map<string, ClassLog>(statuses.map((s, i) => [occ[i]!.key, { key: occ[i]!.key, courseId: 'cse', date: occ[i]!.date, status: s, updatedAt: '' }]));

  test('percentage, unmarked, and allowed absences', () => {
    const s = attendanceStats(occ, logs(['present', 'present', 'present', 'absent']), occ[5]!.date, 80);
    // 75% so far, but 3 absences are still allowed: the minimum can be met, so it's "close", not "below".
    expect(s).toMatchObject({ total: 24, held: 6, present: 3, absent: 1, unmarked: 2, pct: 75, status: 'close' });
    // floor(24 * 20%) = 4 allowed absences
    expect(s.absencesLeft).toBe(3);
  });

  test('warns when getting close to the minimum', () => {
    const s = attendanceStats(occ, logs([...Array(5).fill('present'), 'absent'] as ('present' | 'absent')[]), occ[6]!.date, 80);
    expect(s.pct).toBeCloseTo(83.3, 1);
    expect(s.status).toBe('close');
    expect(attendanceStats(occ, new Map(), '2026-10-01', 80).status).toBe('none');
    // Five absences when four are allowed: the minimum can no longer be met.
    expect(attendanceStats(occ, logs(['present', 'absent', 'absent', 'absent', 'absent', 'absent']), occ[6]!.date, 80).status).toBe('below');
  });

  test('a class later today is not held yet, so it is not waiting to be marked', () => {
    const today = occ[5]!.date;
    const before = attendanceStats(occ, logs(['present', 'present', 'present', 'absent']), today, 80, '07:00');
    expect(before).toMatchObject({ held: 5, unmarked: 1 });
    const after = attendanceStats(occ, logs(['present', 'present', 'present', 'absent']), today, 80, occ[5]!.start);
    expect(after).toMatchObject({ held: 6, unmarked: 2 });
  });
});

describe('colours', () => {
  test('palette is unique and every colour gets readable text', () => {
    expect(new Set(PALETTE.map((p) => p.hex)).size).toBe(PALETTE.length);
    // WCAG AA for small text (chips are ~11px), including the lighter shade used for linked labs.
    for (const p of PALETTE) {
      expect(contrastRatio(p.hex, textOn(p.hex)), p.name).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(lighten(p.hex), textOn(lighten(p.hex))), `${p.name} (lab)`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('default event types use distinct colours', () => {
    const owners = DEFAULT_EVENT_TYPES.map((t) => ({ kind: 'eventType' as const, id: t.id, label: t.label, color: t.color }));
    expect(duplicateColors(owners)).toEqual([]);
  });

  test('uniqueness lookup and next free colour', () => {
    const owners = [
      { kind: 'eventType' as const, id: 'ct', label: 'CT', color: '#DC2626' },
      { kind: 'course' as const, id: 'c0', label: 'CSE 1110', color: PALETTE[0]!.hex },
      { kind: 'course' as const, id: 'c1', label: 'CSE 1111', color: PALETTE[1]!.hex },
    ];
    expect(colorOwner('#dc2626', owners)?.label).toBe('CT');
    expect(colorOwner('#dc2626', owners, 'ct')).toBeUndefined();
    expect(nextFreeColor(owners)).toBe(PALETTE[2]!.hex);
    expect(lighten('#000000', 0.5)).toBe('#808080');
  });
});

describe('lab linking', () => {
  const theory = course({ id: 't', code: 'CSE 1111', title: 'Structured Programming Language' });
  const other = course({ id: 'o', code: 'CSE 2213', title: 'Discrete Mathematics' });

  test('matches by title (ignoring "Laboratory") and code', () => {
    expect(suggestTheoryLink({ code: 'CSE 1112', title: 'Structured Programming Language Laboratory', kind: 'lab' }, [other, theory])?.id).toBe('t');
    expect(suggestTheoryLink({ code: 'CSE1112', title: 'SPL Lab', kind: 'lab' }, [theory])).toBeUndefined();
    expect(suggestTheoryLink({ code: 'EEE 1112', title: 'Structured Programming Language Lab', kind: 'lab' }, [theory])).toBeUndefined();
    expect(suggestTheoryLink({ code: 'CSE 1112', title: 'Structured Programming Laboratory', kind: 'lab' }, [theory])?.id).toBe('t');
  });
});

describe('agenda, layers, filters, search', () => {
  const cse = course({ id: 'cse', code: 'CSE 1111', days: ['SAT', 'TUE'] });
  const lab = course({ id: 'lab', code: 'CSE 1112', title: 'SPL Lab', kind: 'lab', days: ['MON'] });
  const input = {
    calendar: CAL,
    courses: [cse, lab],
    occurrences: [...generateCourse(cse, CAL).occurrences, ...generateCourse(lab, CAL).occurrences],
    assessments: [assess({ id: 'ct1', courseId: 'cse', type: 'ct', date: '2026-11-10', done: true }), assess({ id: 'lt', courseId: 'lab', type: 'labtask', date: '2026-11-09' })],
    events: [
      { id: 'club', title: 'Robotics club', date: '2026-11-01', allDay: false, start: '17:00', end: '18:00', categoryId: 'club', repeat: { days: ['SUN' as const], until: '2026-11-30' }, exdates: ['2026-11-15'], createdAt: '', updatedAt: '' },
    ],
    tasks: [{ id: 't1', title: 'Pay fee', due: '2026-11-20', done: false, priority: 'high' as const, subtasks: [], createdAt: '', updatedAt: '' }],
  };
  const items = buildAgenda(input, '2026-11-01', '2026-11-30');
  const filter: ExportFilter = { from: '2026-11-01', to: '2026-11-30', courseIds: [], typeIds: [], courseKinds: [], includeOfficial: true, includeCompleted: true, showRoom: true, showTeacher: false };

  test('collects classes, assessments, repeating events, tasks and official items', () => {
    expect(eventDates(input.events[0]!, '2026-11-01', '2026-11-30')).toEqual(['2026-11-01', '2026-11-08', '2026-11-22', '2026-11-29']);
    const kinds = new Set(items.map((i) => i.kind));
    expect(kinds).toEqual(new Set(['class', 'assessment', 'event', 'task', 'official']));
    expect(items.some((i) => i.officialKind === 'HOLIDAY' && i.date === '2026-11-07')).toBe(true);
    expect(items.some((i) => i.officialKind === 'MAKEUP_DAY' && i.date === '2026-11-05')).toBe(true);
  });

  test('filters by type, kind, completion and official', () => {
    expect(applyFilter(items, { ...filter, typeIds: ['ct'], includeOfficial: false }, input.courses).map((i) => i.refId)).toEqual(['ct1']);
    expect(applyFilter(items, { ...filter, typeIds: ['ct'], includeCompleted: false, includeOfficial: false }, input.courses)).toEqual([]);
    const labOnly = applyFilter(items, { ...filter, courseKinds: ['lab'], includeOfficial: false }, input.courses);
    expect(labOnly.every((i) => !i.courseId || i.courseId === 'lab')).toBe(true);
    expect(applyFilter(items, { ...filter, courseIds: ['lab'] }, input.courses).every((i) => i.kind === 'official' || i.courseId === 'lab')).toBe(true);
  });

  test('layers hide courses, categories, tasks and official items', () => {
    const shown = applyLayers(items, { hiddenCourseIds: ['cse'], hiddenCategoryIds: ['club'], showOfficial: false, showTasks: false });
    expect(shown.every((i) => i.courseId === 'lab')).toBe(true);
  });

  test('search matches across fields', () => {
    expect(search(items, 'robotics', input.courses, []).length).toBe(4);
    expect(search(items, 'spl lab', input.courses, []).every((i) => i.courseId === 'lab')).toBe(true);
  });

  test('multi-day items spread across days', () => {
    const mid = buildAgenda(input, '2026-12-01', '2026-12-31').filter((i) => i.officialKind === 'EXAM_WINDOW');
    expect(spreadMultiDay(mid)).toHaveLength(8);
  });

  test('a multi-day official event shows in a range that starts after its first day, keeping its real first day', () => {
    const advising = { id: 'adv', kind: 'ACADEMIC' as const, title: 'Advising for Spring 2027', start: '2026-11-03', end: '2026-11-06' };
    const withEvent = { ...input, calendar: { ...CAL, events: [...CAL.events, advising] } };
    const later = buildAgenda(withEvent, '2026-11-05', '2026-11-11').find((i) => i.refId === 'adv');
    expect(later).toMatchObject({ date: '2026-11-05', endDate: '2026-11-06', firstDate: '2026-11-03' });
    expect(buildAgenda(withEvent, '2026-11-07', '2026-11-11').some((i) => i.refId === 'adv')).toBe(false);
    expect(buildAgenda(withEvent, '2026-11-01', '2026-11-11').find((i) => i.refId === 'adv')).toMatchObject({ date: '2026-11-03', firstDate: undefined });
  });
});
