import { describe, expect, test } from 'vitest';
import { buildAgenda } from './agenda';
import { classTimeOn, generateSchedule } from './schedule';
import { CAL, course } from './test-helpers';
import { attendanceAlerts, classPlace, countdown, daysAway, dueSoon, nextClass } from './today';
import type { Assessment, ClassLog, Task } from './types';

const se = course({ id: 'se', code: 'CSE 3421', sessions: [{ id: 'se1', days: ['SAT', 'TUE'], start: '08:30', end: '09:50', room: '330' }] });
const cn = course({ id: 'cn', code: 'CSE 3711', sessions: [{ id: 'cn1', days: ['SUN', 'WED'], start: '13:51', end: '15:10', room: '401' }] });
const { occurrences } = generateSchedule([se, cn], CAL);

describe('nextClass', () => {
  test('later today, before it starts', () => {
    const r = nextClass(occurrences, '2026-11-03', '07:00')!; // Tue
    expect(r.occurrence.courseId).toBe('se');
    expect(r.occurrence.date).toBe('2026-11-03');
    expect(r.inProgress).toBe(false);
  });
  test('in progress until it ends', () => {
    expect(nextClass(occurrences, '2026-11-03', '09:00')!.inProgress).toBe(true);
  });
  test('after today\'s last class: the next day with classes', () => {
    const r = nextClass(occurrences, '2026-11-03', '09:50')!;
    expect(r.occurrence).toMatchObject({ courseId: 'cn', date: '2026-11-04', start: '13:51' });
    expect(r.inProgress).toBe(false);
  });
  test('nothing after the trimester', () => {
    expect(nextClass(occurrences, '2027-06-01', '00:00')).toBeUndefined();
  });
});

describe('classPlace', () => {
  test('a makeup-day class is online, others show the room', () => {
    const makeup = occurrences.find((o) => o.isMakeup && o.courseId === 'se')!;
    expect(makeup.date).toBe('2026-11-05');
    expect(classPlace(makeup)).toBe('Online');
    expect(classPlace(occurrences.find((o) => !o.isMakeup && o.courseId === 'se')!)).toBe('330');
    expect(classPlace({ isMakeup: false, room: '' })).toBeUndefined();
  });
});

test('countdown and daysAway wording', () => {
  expect(countdown('08:00', '08:20')).toBe('in 20 min');
  expect(countdown('08:00', '09:00')).toBe('in 1 h');
  expect(countdown('08:00', '09:05')).toBe('in 1 h 5 min');
  expect(countdown('08:31', '08:30')).toBe('now');
  expect(daysAway('2026-11-03', '2026-11-03')).toBe('today');
  expect(daysAway('2026-11-03', '2026-11-04')).toBe('tomorrow');
  expect(daysAway('2026-11-03', '2026-11-10')).toBe('in 7 days');
});

describe('dueSoon', () => {
  const ct: Assessment = { id: 'a1', courseId: 'se', type: 'ct', date: '2026-11-10', history: [], createdAt: '', updatedAt: '' };
  const doneCt: Assessment = { ...ct, id: 'a2', date: '2026-11-08', done: true };
  const late: Assessment = { ...ct, id: 'a3', date: '2026-12-20' };
  const task: Task = { id: 't1', title: 'Lab report', due: '2026-11-04', done: false, priority: 'medium', subtasks: [], createdAt: '', updatedAt: '' };
  const doneTask: Task = { ...task, id: 't2', done: true };
  const items = buildAgenda(
    { calendar: CAL, courses: [se, cn], occurrences, assessments: [ct, doneCt, late], events: [], tasks: [task, doneTask] },
    '2026-11-03',
    '2026-11-17',
  );
  const due = dueSoon(items, '2026-11-03');

  test('open assessments and tasks within 14 days, by date; no classes, nothing done', () => {
    expect(due.filter((i) => i.kind !== 'official').map((i) => i.refId)).toEqual(['t1', 'a1']);
  });
  test('official deadlines are included, days off are not', () => {
    const official = due.filter((i) => i.kind === 'official');
    expect(official.length).toBeGreaterThan(0);
    expect(official.every((i) => i.officialKind === 'ACADEMIC' || i.officialKind === 'PAYMENT' || i.officialKind === 'EXAM')).toBe(true);
    // The 50% refund deadline (calendar v2) is on 9 Nov.
    expect(official.some((i) => i.date === '2026-11-09')).toBe(true);
  });
  test('sorted by date', () => {
    const dates = due.map((i) => i.date);
    expect(dates).toEqual([...dates].sort());
  });
});

describe('attendanceAlerts', () => {
  const seOcc = occurrences.filter((o) => o.courseId === 'se');
  const logs = (absent: number) => {
    const m = new Map<string, ClassLog>();
    seOcc.forEach((o, i) => m.set(o.key, { key: o.key, courseId: 'se', date: o.date, status: i < absent ? 'absent' : 'present', updatedAt: '' }));
    return m;
  };
  test('no alert when on track', () => {
    expect(attendanceAlerts([se, cn], occurrences, logs(0), '2027-01-31')).toEqual([]);
  });
  test('close, then below the minimum; worst first', () => {
    // 24 classes, 80% minimum: 4 absences allowed.
    expect(attendanceAlerts([se, cn], occurrences, logs(3), '2027-01-31')[0]).toMatchObject({ course: { id: 'se' }, stats: { status: 'close' } });
    expect(attendanceAlerts([se, cn], occurrences, logs(5), '2027-01-31')[0]).toMatchObject({ course: { id: 'se' }, stats: { status: 'below' } });
  });
});

test('classTimeOn: the class time on a date, or nothing when there is no class', () => {
  expect(classTimeOn(occurrences, 'se', '2026-11-03')).toEqual({ start: '08:30', end: '09:50' });
  expect(classTimeOn(occurrences, 'se', '2026-11-04')).toBeUndefined();
  expect(classTimeOn(occurrences, 'se', '2026-11-07')).toBeUndefined(); // holiday
});
