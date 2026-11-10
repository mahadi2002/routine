import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { course } from '../engine/test-helpers';
import { safeUrl } from '../lib/safeUrl';
import { BackupError, exportBackup, importBackup, parseBackup } from './backup';
import { RoutineDB } from './db';
import { WEEK } from '../engine/dates';
import { editTask } from '../engine/taskRepeat';
import type { Task } from '../engine/types';
import { applyTaskEdit, assignColor, deleteCourse, eventTypes, latestCalendar, moveClassLog, postponeAssessment, seed, setAttendance, setClassNote, toggleTaskDay } from './repo';

let db: RoutineDB;
beforeEach(async () => {
  db = new RoutineDB(`test-${Math.random()}`);
  await seed(db);
});
afterEach(() => db.delete());

describe('seed', () => {
  test('loads the bundled calendar and defaults once', async () => {
    expect((await latestCalendar(db, 'uiu-263'))?.classesStart).toBe('2026-10-27');
    await db.categories.delete('club');
    await seed(db);
    expect(await db.categories.get('club')).toBeUndefined();
    expect((await eventTypes(db)).find((t) => t.id === 'ct')?.icon).toBe('📝');
  });
});

describe('colour uniqueness', () => {
  test('refuses a taken colour unless swapping, then swaps', async () => {
    await db.courses.put(course({ id: 'c1', color: '#0369a1' }));
    const blocker = await assignColor(db, { kind: 'course', id: 'c1' }, '#dc2626', false);
    expect(blocker?.label).toBe('CT');
    await assignColor(db, { kind: 'course', id: 'c1' }, '#dc2626', true);
    expect((await db.courses.get('c1'))?.color).toBe('#dc2626');
    expect((await eventTypes(db)).find((t) => t.id === 'ct')?.color).toBe('#0369a1');
  });
});

describe('records', () => {
  test('postponing keeps history', async () => {
    await db.assessments.put({ id: 'a', courseId: 'c1', type: 'ct', date: '2026-11-10', history: [], createdAt: '', updatedAt: '' });
    await postponeAssessment(db, 'a', '2026-11-17');
    const a = await db.assessments.get('a');
    expect(a?.date).toBe('2026-11-17');
    expect(a?.history.map((h) => [h.from, h.to])).toEqual([['2026-11-10', '2026-11-17']]);
  });

  test('a moved class takes its mark and note to the new day; a day that already has one keeps its own', async () => {
    await setAttendance(db, 'c1', '2026-11-03', 'present');
    await setClassNote(db, 'c1', '2026-11-03', 'Quiz');
    await moveClassLog(db, 'c1|2026-11-03', 'c1', '2026-11-05');
    expect(await db.classLogs.get('c1|2026-11-03')).toBeUndefined();
    expect(await db.classLogs.get('c1|2026-11-05')).toMatchObject({ date: '2026-11-05', status: 'present', note: 'Quiz' });
    await setAttendance(db, 'c1', '2026-11-10', 'absent');
    await moveClassLog(db, 'c1|2026-11-05', 'c1', '2026-11-10');
    expect((await db.classLogs.get('c1|2026-11-10'))?.status).toBe('absent');
    expect((await db.classLogs.get('c1|2026-11-05'))?.status).toBe('present');
  });

  test('a second class of the course that day is marked on its own key', async () => {
    await setAttendance(db, 'c1', '2026-11-03', 'present');
    await setAttendance(db, 'c1', '2026-11-03', 'absent', 'c1|2026-11-03|2');
    expect((await db.classLogs.get('c1|2026-11-03'))?.status).toBe('present');
    expect((await db.classLogs.get('c1|2026-11-03|2'))?.status).toBe('absent');
  });

  test('deleting a course removes its keyed data and unlinks labs', async () => {
    await db.courses.bulkPut([course({ id: 'c1' }), course({ id: 'lab', kind: 'lab', linkedCourseId: 'c1' })]);
    await setAttendance(db, 'c1', '2026-10-31', 'present');
    await deleteCourse(db, 'c1');
    expect(await db.classLogs.count()).toBe(0);
    expect((await db.courses.get('lab'))?.linkedCourseId).toBeUndefined();
  });
});

const daily: Task = { id: 't', title: 'Study', due: '2026-11-02', repeat: { days: [...WEEK], until: '2026-11-30' }, done: false, priority: 'medium', subtasks: [], createdAt: '', updatedAt: '' };

describe('repeating tasks', () => {
  test('ticking one day writes that day only, and ticking again clears it', async () => {
    await db.tasks.put(daily);
    await toggleTaskDay(db, daily, '2026-11-02');
    expect((await db.taskLogs.get('t|2026-11-02'))?.done).toBe(true);
    expect(await db.taskLogs.get('t|2026-11-03')).toBeUndefined();
    expect((await db.tasks.get('t'))?.done).toBe(false);
    await toggleTaskDay(db, daily, '2026-11-02');
    expect((await db.taskLogs.get('t|2026-11-02'))?.done).toBe(false);
  });

  test('a split moves later ticks to the new series; deleting removes the ticks', async () => {
    await db.tasks.put(daily);
    await toggleTaskDay(db, daily, '2026-11-02');
    await toggleTaskDay(db, daily, '2026-11-05');
    const r = editTask(daily, '2026-11-04', { title: 'Revise', due: '2026-11-04', repeat: daily.repeat }, 'following', '2026-11-04T00:00:00.000Z', () => 'u');
    await applyTaskEdit(db, r);
    expect((await db.taskLogs.where('taskId').equals('t').toArray()).map((l) => l.date)).toEqual(['2026-11-02']);
    expect((await db.taskLogs.get('u|2026-11-05'))?.done).toBe(true);
    const removed = await applyTaskEdit(db, editTask((await db.tasks.get('u'))!, '2026-11-04', 'delete', 'all', ''));
    expect(removed.map((l) => l.key)).toEqual(['u|2026-11-05']);
    expect(await db.taskLogs.where('taskId').equals('u').count()).toBe(0);
  });
});

describe('backup', () => {
  test('carries repeating tasks and their day ticks; older files without them still restore', async () => {
    await db.tasks.put(daily);
    await toggleTaskDay(db, daily, '2026-11-02');
    const json = JSON.parse(JSON.stringify(await exportBackup(db)));
    const other = new RoutineDB(`test-${Math.random()}`);
    await importBackup(other, parseBackup(json));
    expect((await other.tasks.get('t'))?.repeat?.until).toBe('2026-11-30');
    expect((await other.taskLogs.get('t|2026-11-02'))?.done).toBe(true);
    delete json.data.taskLogs;
    json.version = 1;
    expect(parseBackup(json).data.taskLogs).toEqual([]);
    json.data.tasks[0].repeat.days = ['XYZ'];
    expect(() => parseBackup(json)).toThrow(/task 0 repeat/);
    await other.delete();
  });

  test('round-trips through JSON', async () => {
    await db.courses.put(course({ id: 'c1', days: ['SAT'] }));
    await setAttendance(db, 'c1', '2026-10-31', 'absent');
    const json = JSON.parse(JSON.stringify(await exportBackup(db)));
    const other = new RoutineDB(`test-${Math.random()}`);
    await seed(other);
    await importBackup(other, parseBackup(json));
    expect((await other.classLogs.get('c1|2026-10-31'))?.status).toBe('absent');
    expect(await other.courses.count()).toBe(1);
    await other.delete();
  });

  test('rejects bad files and strips unsafe links', async () => {
    expect(() => parseBackup({ hello: 1 })).toThrow(BackupError);
    const b = JSON.parse(JSON.stringify(await exportBackup(db)));
    b.data.courses = [{ ...course({ id: 'x', days: ['SAT'] }), link: 'javascript:alert(1)' }];
    expect(parseBackup(b).data.courses[0]!.link).toBeUndefined();
    b.data.courses[0].sessions[0].start = '25:00';
    expect(() => parseBackup(b)).toThrow(/course 0 sessions/);
  });

  test('safeUrl only allows http(s)', () => {
    expect(safeUrl('https://classroom.google.com/c/abc')).toBe('https://classroom.google.com/c/abc');
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('data:text/html,hi')).toBeUndefined();
    expect(safeUrl('not a url')).toBeUndefined();
  });
});
