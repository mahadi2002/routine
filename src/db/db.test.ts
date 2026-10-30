import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { course } from '../engine/test-helpers';
import { safeUrl } from '../lib/safeUrl';
import { BackupError, exportBackup, importBackup, parseBackup } from './backup';
import { RoutineDB } from './db';
import { assignColor, deleteCourse, eventTypes, latestCalendar, postponeAssessment, seed, setAttendance } from './repo';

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

  test('deleting a course removes its keyed data and unlinks labs', async () => {
    await db.courses.bulkPut([course({ id: 'c1' }), course({ id: 'lab', kind: 'lab', linkedCourseId: 'c1' })]);
    await setAttendance(db, 'c1', '2026-10-31', 'present');
    await deleteCourse(db, 'c1');
    expect(await db.classLogs.count()).toBe(0);
    expect((await db.courses.get('lab'))?.linkedCourseId).toBeUndefined();
  });
});

describe('backup', () => {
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
