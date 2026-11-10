import { describe, expect, test } from 'vitest';
import { addExtraClass, deleteClass, editClass, editEvent } from './edits';
import { generateCourse } from './schedule';
import { CAL, course, seqId } from './test-helpers';
import type { Course, CustomEvent } from './types';

const ctx = { classesStart: CAL.classesStart, newId: seqId };
const occ = (c: Course, date: string) => {
  const o = generateCourse(c, CAL).occurrences.find((x) => x.date === date);
  if (!o) throw new Error(`no class on ${date}`);
  return o;
};
const dates = (c: Course) => generateCourse(c, CAL).occurrences.map((o) => o.date);

describe('class edit scopes', () => {
  const c = course({ id: 'k', days: ['SAT', 'TUE'] });

  test('cancel "this one" removes a single class and reports it', () => {
    const next = deleteClass(c, occ(c, '2026-11-03'), 'one', ctx);
    expect(dates(next)).not.toContain('2026-11-03');
    expect(dates(next)).toHaveLength(23);
    expect(generateCourse(next, CAL).removed.some((r) => r.reason === 'personal' && r.date === '2026-11-03')).toBe(true);
  });

  test('cancel "this and following" ends the series', () => {
    const next = deleteClass(c, occ(c, '2026-12-15'), 'following', ctx);
    expect(dates(next).every((d) => d < '2026-12-15')).toBe(true);
    expect(dates(next)).toContain('2026-12-01');
  });

  test('cancel "all" removes the session', () => {
    const next = deleteClass(c, occ(c, '2026-12-15'), 'all', ctx);
    expect(dates(next)).toEqual([]);
  });

  test('a class the student moved stays moved when a later calendar makes its original date a holiday', () => {
    const moved = editClass(c, occ(c, '2026-11-03'), { toDate: '2026-11-04' }, 'one', ctx);
    const later = { ...CAL, rules: [...CAL.rules, { id: 'h-new', type: 'HOLIDAY' as const, start: '2026-11-03', title: 'New holiday' }] };
    const s = generateCourse(moved, later);
    expect(s.occurrences.find((o) => o.date === '2026-11-04')).toMatchObject({ movedFrom: '2026-11-03', movedBy: 'personal' });
    expect(s.occurrences.some((o) => o.date === '2026-11-03')).toBe(false);
    expect(s.removed.some((r) => r.date === '2026-11-03')).toBe(false);
  });

  test('cancelling a makeup class works on the makeup date', () => {
    const next = deleteClass(c, occ(c, '2026-11-05'), 'one', ctx);
    expect(dates(next)).not.toContain('2026-11-05');
  });

  test('move "this one" changes date and time, keeps track and records where it came from', () => {
    const next = editClass(c, occ(c, '2026-11-03'), { toDate: '2026-11-04', start: '11:11', end: '12:30' }, 'one', ctx);
    const moved = occ(next, '2026-11-04');
    expect(moved).toMatchObject({ movedFrom: '2026-11-03', movedBy: 'personal', start: '11:11', track: 'TUE' });
    expect(dates(next)).not.toContain('2026-11-03');
    // Moving it again replaces the first move rather than stacking.
    const again = editClass(next, moved, { toDate: '2026-11-02' }, 'one', ctx);
    expect(again.exceptions).toHaveLength(1);
    expect(occ(again, '2026-11-02').movedFrom).toBe('2026-11-03');
  });

  test('"this and following" splits the session; earlier classes keep the old time', () => {
    const next = editClass(c, occ(c, '2026-12-15'), { start: '14:00', end: '15:20', room: '505' }, 'following', ctx);
    expect(next.sessions).toHaveLength(2);
    expect(occ(next, '2026-12-01')).toMatchObject({ start: '08:30', room: '301' });
    expect(occ(next, '2026-12-15')).toMatchObject({ start: '14:00', room: '505' });
    expect(occ(next, '2026-12-31')).toMatchObject({ start: '14:00', isMakeup: true });
    expect(dates(next)).toHaveLength(24);
  });

  test('"this and following" on the first class behaves like "all"', () => {
    const next = editClass(c, occ(c, '2026-10-27'), { room: '999' }, 'following', ctx);
    expect(next.sessions).toHaveLength(1);
    expect(generateCourse(next, CAL).occurrences.every((o) => o.room === '999')).toBe(true);
  });

  test('"following" can change days', () => {
    const next = editClass(c, occ(c, '2026-12-15'), { days: ['SUN', 'WED'] }, 'following', ctx);
    const after = generateCourse(next, CAL).occurrences.filter((o) => o.date >= '2026-12-15');
    expect(new Set(after.map((o) => o.track))).toEqual(new Set(['SUN', 'WED']));
  });

  test('"all" edits the series in place', () => {
    const next = editClass(c, occ(c, '2026-12-15'), { room: '808' }, 'all', ctx);
    expect(generateCourse(next, CAL).occurrences.every((o) => o.room === '808')).toBe(true);
  });

  test('extra classes can be added, moved and deleted', () => {
    const withExtra = addExtraClass(c, '2026-11-02', '16:00', '17:20', 'Lab 2', seqId);
    const extra = occ(withExtra, '2026-11-02');
    expect(extra).toMatchObject({ isExtra: true, track: 'MON' });
    const moved = editClass(withExtra, extra, { toDate: '2026-11-09' }, 'one', ctx);
    expect(dates(moved)).toContain('2026-11-09');
    expect(dates(deleteClass(moved, occ(moved, '2026-11-09'), 'one', ctx))).toHaveLength(24);
  });
});

describe('custom event edit scopes', () => {
  const ev: CustomEvent = {
    id: 'e',
    title: 'Club meeting',
    date: '2026-11-01',
    allDay: false,
    start: '17:00',
    end: '18:00',
    repeat: { days: ['SUN'], until: '2026-12-31' },
    createdAt: '',
    updatedAt: '',
  };

  test('"one" delete adds an exdate', () => {
    const r = editEvent(ev, '2026-11-15', 'delete', 'one', 'now', seqId);
    expect(r.put[0]!.exdates).toEqual(['2026-11-15']);
  });

  test('"one" edit splits off a single event', () => {
    const r = editEvent(ev, '2026-11-15', { start: '19:00' }, 'one', 'now', seqId);
    expect(r.put).toHaveLength(2);
    expect(r.put[1]).toMatchObject({ date: '2026-11-15', start: '19:00', repeat: undefined });
  });

  test('"following" ends the old series and starts a new one', () => {
    const r = editEvent(ev, '2026-11-15', { title: 'Club (new room)' }, 'following', 'now', seqId);
    expect(r.put[0]!.repeat!.until).toBe('2026-11-14');
    expect(r.put[1]).toMatchObject({ date: '2026-11-15', title: 'Club (new room)' });
  });

  test('"all" delete removes the record', () => {
    expect(editEvent(ev, '2026-11-15', 'delete', 'all', 'now').remove).toEqual(['e']);
  });

  test('"all" edited from a later week keeps the series start, or shifts it by the days the opened one moved', () => {
    // The form sends the opened day (15 Nov) as the date: the series must still start on 1 Nov.
    const kept = editEvent(ev, '2026-11-15', { title: 'Club', date: '2026-11-15', repeat: ev.repeat }, 'all', 'now');
    expect(kept.put[0]).toMatchObject({ date: '2026-11-01', title: 'Club' });
    // Moving the opened one two days later moves every occurrence two days later.
    const moved = editEvent(ev, '2026-11-15', { date: '2026-11-17', repeat: { days: ['TUE'], until: '2026-12-31' } }, 'all', 'now');
    expect(moved.put[0]!.date).toBe('2026-11-03');
  });

  test('"following" with repeat turned off makes the rest a single event', () => {
    const r = editEvent(ev, '2026-11-15', { date: '2026-11-15', repeat: undefined }, 'following', 'now', seqId);
    expect(r.put[1]).toMatchObject({ date: '2026-11-15', repeat: undefined });
  });
});

describe('two classes of one course on one day', () => {
  test('an extra class beside the regular one gets its own key; the regular one keeps the plain key', () => {
    const c = course({ id: 'k', days: ['TUE'] });
    const regular = generateCourse(c, CAL).occurrences.find((o) => o.date >= '2026-11-03')!;
    const withExtra = { ...c, exceptions: [{ id: 'x1', kind: 'extra' as const, date: regular.date, start: '18:00', end: '19:20' }] };
    const same = generateCourse(withExtra, CAL).occurrences.filter((o) => o.date === regular.date);
    expect(same.map((o) => o.key)).toEqual([`k|${regular.date}`, `k|${regular.date}|2`]);
  });
});
