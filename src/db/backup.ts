import { isHM, isISODate, WEEK } from '../engine/dates';
import type { Assessment, Category, ClassLog, Course, CustomEvent, Task, TaskLog } from '../engine/types';
import { safeUrl } from '../lib/safeUrl';
import type { ExportPreset, RoutineDB, Setting } from './db';

export const BACKUP_FORMAT = 'routine-backup';
/** 2: repeating tasks and their day ticks (`taskLogs`). Version 1 files still restore. */
export const BACKUP_VERSION = 2;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  data: {
    courses: Course[];
    assessments: Assessment[];
    events: CustomEvent[];
    tasks: Task[];
    categories: Category[];
    classLogs: ClassLog[];
    taskLogs: TaskLog[];
    settings: Setting[];
    presets: ExportPreset[];
  };
}

export async function exportBackup(db: RoutineDB, now = new Date().toISOString()): Promise<Backup> {
  const [courses, assessments, events, tasks, categories, classLogs, taskLogs, settings, presets] = await Promise.all([
    db.courses.toArray(),
    db.assessments.toArray(),
    db.events.toArray(),
    db.tasks.toArray(),
    db.categories.toArray(),
    db.classLogs.toArray(),
    db.taskLogs.toArray(),
    db.settings.toArray(),
    db.presets.toArray(),
  ]);
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now, data: { courses, assessments, events, tasks, categories, classLogs, taskLogs, settings, presets } };
}

export class BackupError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => typeof v === 'string';
const optStr = (v: unknown) => v === undefined || typeof v === 'string';
const optDate = (v: unknown) => v === undefined || isISODate(v);
const optHM = (v: unknown) => v === undefined || isHM(v);
const days = (v: unknown) => Array.isArray(v) && v.every((d) => (WEEK as readonly unknown[]).includes(d));

function check(ok: boolean, what: string) {
  if (!ok) throw new BackupError(`Invalid backup: ${what}`);
}

function list<T>(data: Record<string, unknown>, key: string, each: (r: Record<string, unknown>, i: number) => void): T[] {
  const v = data[key] ?? [];
  check(Array.isArray(v), `${key} is not a list`);
  (v as unknown[]).forEach((r, i) => {
    check(isObj(r), `${key}[${i}] is not an object`);
    each(r as Record<string, unknown>, i);
  });
  return v as T[];
}

/** Validates an untrusted backup file. Throws BackupError with a readable reason. Drops unsafe links. */
export function parseBackup(json: unknown): Backup {
  check(isObj(json) && json.format === BACKUP_FORMAT, 'not a রুটিন backup file');
  const j = json as Record<string, unknown>;
  check(typeof j.version === 'number' && j.version <= BACKUP_VERSION, 'made by a newer version of the app');
  check(isObj(j.data), 'missing data');
  const d = j.data as Record<string, unknown>;

  const courses = list<Course>(d, 'courses', (c, i) => {
    check(str(c.id) && str(c.code) && str(c.title) && str(c.color) && (c.kind === 'theory' || c.kind === 'lab'), `course ${i}`);
    check(Array.isArray(c.sessions) && (c.sessions as unknown[]).every((s) => isObj(s) && str(s.id) && days(s.days) && isHM(s.start) && isHM(s.end) && optDate(s.from) && optDate(s.until)), `course ${i} sessions`);
    check(Array.isArray(c.exceptions) && (c.exceptions as unknown[]).every((e) => isObj(e) && str(e.id) && isISODate(e.date)), `course ${i} changes`);
    const m = c.marks as Record<string, unknown> | undefined;
    const score = (x: unknown) => isObj(x) && str(x.id) && typeof x.got === 'number' && typeof x.outOf === 'number';
    check(
      m === undefined ||
        (isObj(m) &&
          Array.isArray(m.parts) &&
          (m.parts as unknown[]).every(
            (p) => isObj(p) && str(p.id) && typeof p.label === 'string' && typeof p.weight === 'number' && ['best', 'exam', 'attendance'].includes(p.kind as string) && Array.isArray(p.scores) && (p.scores as unknown[]).every(score) && (p.attendance === undefined || (isObj(p.attendance) && (p.attendance.bands === undefined || Array.isArray(p.attendance.bands)))),
          )) ||
        (isObj(m) &&
          Array.isArray(m.entries) &&
          (m.entries as unknown[]).every((e) => isObj(e) && str(e.componentId) && typeof e.got === 'number' && typeof e.outOf === 'number') &&
          (m.components === undefined || (Array.isArray(m.components) && (m.components as unknown[]).every((k) => isObj(k) && str(k.id) && str(k.label) && typeof k.weight === 'number')))),
      `course ${i} marks`,
    );
    c.link = safeUrl(c.link);
  });
  const assessments = list<Assessment>(d, 'assessments', (a, i) => {
    check(str(a.id) && str(a.courseId) && str(a.type) && isISODate(a.date) && optHM(a.start) && optHM(a.end), `assessment ${i}`);
    check(Array.isArray(a.history), `assessment ${i} history`);
  });
  const events = list<CustomEvent>(d, 'events', (e, i) => {
    check(str(e.id) && str(e.title) && isISODate(e.date) && optHM(e.start) && optHM(e.end), `event ${i}`);
    check(e.repeat === undefined || (isObj(e.repeat) && days(e.repeat.days) && isISODate(e.repeat.until)), `event ${i} repeat`);
    e.link = safeUrl(e.link);
  });
  const tasks = list<Task>(d, 'tasks', (t, i) => {
    check(str(t.id) && str(t.title) && optDate(t.due) && Array.isArray(t.subtasks), `task ${i}`);
    check(t.repeat === undefined || (isObj(t.repeat) && days(t.repeat.days) && isISODate(t.repeat.until) && isISODate(t.due)), `task ${i} repeat`);
    check(t.exdates === undefined || (Array.isArray(t.exdates) && t.exdates.every(isISODate)), `task ${i} skipped days`);
  });
  const categories = list<Category>(d, 'categories', (c, i) => check(str(c.id) && str(c.name) && str(c.color), `category ${i}`));
  const classLogs = list<ClassLog>(d, 'classLogs', (l, i) => check(str(l.key) && str(l.courseId) && isISODate(l.date), `class log ${i}`));
  const taskLogs = list<TaskLog>(d, 'taskLogs', (l, i) => check(str(l.key) && str(l.taskId) && isISODate(l.date) && typeof l.done === 'boolean', `task tick ${i}`));
  const settings = list<Setting>(d, 'settings', (s, i) => check(str(s.key), `setting ${i}`));
  const presets = list<ExportPreset>(d, 'presets', (p, i) => check(str(p.id) && str(p.name) && isObj(p.filter), `preset ${i}`));
  for (const c of courses) check(optStr(c.linkedCourseId), 'course link');

  return {
    format: BACKUP_FORMAT,
    version: j.version as number,
    exportedAt: str(j.exportedAt) ? (j.exportedAt as string) : '',
    data: { courses, assessments, events, tasks, categories, classLogs, taskLogs, settings, presets },
  };
}

/** Replaces all student data with the backup. Official calendars are kept. */
export async function importBackup(db: RoutineDB, b: Backup): Promise<void> {
  const tables = [db.courses, db.assessments, db.events, db.tasks, db.categories, db.classLogs, db.taskLogs, db.settings, db.presets];
  await db.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
    await db.courses.bulkPut(b.data.courses);
    await db.assessments.bulkPut(b.data.assessments);
    await db.events.bulkPut(b.data.events);
    await db.tasks.bulkPut(b.data.tasks);
    await db.categories.bulkPut(b.data.categories);
    await db.classLogs.bulkPut(b.data.classLogs);
    await db.taskLogs.bulkPut(b.data.taskLogs);
    await db.settings.bulkPut(b.data.settings);
    await db.presets.bulkPut(b.data.presets);
  });
}
