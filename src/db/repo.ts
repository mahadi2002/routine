import uiu263 from '../../data/calendars/uiu-263.json';
import uiu263Graduate from '../../data/calendars/uiu-263-graduate.json';
import uiu263Pharmacy from '../../data/calendars/uiu-263-pharmacy.json';
import catalogFile from '../../data/uiu/catalog.json';
import { calendarIdFor, findDepartment, type Catalog } from '../engine/catalog';
import type { Profile } from '../engine/profile';
import { carryOver, carryOverPrefs } from '../engine/carryOver';
import { colorOwner, type ColorOwner } from '../engine/colors';
import { DEFAULT_EVENT_TYPES } from '../engine/eventTypes';
import { taskLogKey, type TaskEditResult } from '../engine/taskRepeat';
import type {
  Assessment,
  CalendarFile,
  CalendarVersion,
  Category,
  ClassLog,
  Course,
  EventTypeStyle,
  ISODate,
  Task,
  TaskLog,
} from '../engine/types';
import type { RoutineDB } from './db';

export const BUNDLED_CALENDARS: readonly CalendarFile[] = [uiu263, uiu263Graduate, uiu263Pharmacy] as CalendarFile[];
export const DEFAULT_TRIMESTER_ID = 'uiu-263';
/** The trimester রুটিন plans for now, as a UIU code. */
export const CURRENT_TRIMESTER_CODE = '263';
export const CATALOG = catalogFile as Catalog;

export const DEFAULT_CATEGORIES: readonly Category[] = [
  { id: 'study', name: 'Study', icon: '📚', color: '#0d9488' },
  { id: 'club', name: 'Club', icon: '🎭', color: '#7c3aed' },
  { id: 'job', name: 'TA / Job', icon: '💼', color: '#78716c' },
  { id: 'personal', name: 'Personal', icon: '🏠', color: '#d97706' },
];

export const nowIso = () => new Date().toISOString();
/** Timestamp for seeded defaults: any real edit on another device wins over them. */
export const EPOCH = '1970-01-01T00:00:00.000Z';
export const newId = () => crypto.randomUUID();

/** Loads bundled calendars (newer versions replace older ones) and first-run defaults. Safe to run on every start. */
export async function seed(db: RoutineDB): Promise<void> {
  await db.transaction('rw', [db.institutions, db.trimesters, db.calendarVersions, db.categories, db.settings], async () => {
    for (const f of BUNDLED_CALENDARS) {
      await db.institutions.put(f.institution);
      await db.trimesters.put(f.trimester);
      const existing = await db.calendarVersions.get(f.version.id);
      if (!existing || existing.version <= f.version.version) await db.calendarVersions.put(f.version);
    }
    if (!(await db.settings.get('seeded'))) {
      await db.categories.bulkPut(DEFAULT_CATEGORIES.map((c) => ({ ...c, updatedAt: EPOCH })));
      await db.settings.put({ key: 'eventTypes', value: DEFAULT_EVENT_TYPES, updatedAt: EPOCH });
      await db.settings.put({ key: 'activeTrimester', value: DEFAULT_TRIMESTER_ID, updatedAt: EPOCH });
      await db.settings.put({ key: 'seeded', value: true });
    }
  });
}

/** Latest published calendar version of a trimester. */
export async function latestCalendar(db: RoutineDB, trimesterId: string): Promise<CalendarVersion | undefined> {
  const all = await db.calendarVersions.where('trimesterId').equals(trimesterId).toArray();
  return all.sort((a, b) => b.version - a.version)[0];
}

export async function getSetting<T>(db: RoutineDB, key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return s ? (s.value as T) : fallback;
}

export function setSetting(db: RoutineDB, key: string, value: unknown) {
  return db.settings.put({ key, value, updatedAt: nowIso() });
}

export async function eventTypes(db: RoutineDB): Promise<EventTypeStyle[]> {
  const saved = await getSetting<EventTypeStyle[]>(db, 'eventTypes', []);
  // New default types added in later versions show up with their default style.
  return DEFAULT_EVENT_TYPES.map((d) => saved.find((s) => s.id === d.id) ?? d);
}

export async function colorOwners(db: RoutineDB): Promise<ColorOwner[]> {
  const [courses, types, cats] = await Promise.all([db.courses.toArray(), eventTypes(db), db.categories.toArray()]);
  return ownersOf(courses, types, cats);
}

export function ownersOf(courses: readonly Course[], types: readonly EventTypeStyle[], cats: readonly Category[]): ColorOwner[] {
  return [
    ...courses.map((c) => ({ kind: 'course' as const, id: c.id, label: c.code, color: c.color })),
    ...types.map((t) => ({ kind: 'eventType' as const, id: t.id, label: t.label, color: t.color })),
    ...cats.map((c) => ({ kind: 'category' as const, id: c.id, label: c.name, color: c.color })),
  ];
}

async function setOwnerColor(db: RoutineDB, owner: Pick<ColorOwner, 'kind' | 'id'>, color: string) {
  if (owner.kind === 'course') await db.courses.update(owner.id, { color, updatedAt: nowIso() });
  else if (owner.kind === 'category') await db.categories.update(owner.id, { color, updatedAt: nowIso() });
  else {
    const types = await eventTypes(db);
    await setSetting(db, 'eventTypes', types.map((t) => (t.id === owner.id ? { ...t, color } : t)));
  }
}

/**
 * Give `target` the colour `color`. If someone else has it and `swap` is true, they get target's old colour
 * ("Used by CT. Swap?"). Returns the owner that blocked the change, if any.
 */
export async function assignColor(
  db: RoutineDB,
  target: Pick<ColorOwner, 'kind' | 'id'>,
  color: string,
  swap: boolean,
): Promise<ColorOwner | undefined> {
  return db.transaction('rw', [db.courses, db.categories, db.settings], async () => {
    const owners = await colorOwners(db);
    const me = owners.find((o) => o.kind === target.kind && o.id === target.id);
    const other = colorOwner(color, owners, target.id);
    if (other && !swap) return other;
    if (other && me) await setOwnerColor(db, other, me.color);
    await setOwnerColor(db, target, color);
    return undefined;
  });
}

// ---------- Records ----------

export async function saveCourse(db: RoutineDB, c: Course) {
  await db.courses.put({ ...c, updatedAt: nowIso() });
}

/** Deletes a course and everything keyed to it. */
export async function deleteCourse(db: RoutineDB, id: string) {
  await db.transaction('rw', [db.courses, db.assessments, db.classLogs, db.events, db.tasks], async () => {
    await db.courses.delete(id);
    await db.assessments.where('courseId').equals(id).delete();
    await db.classLogs.where('courseId').equals(id).delete();
    await db.courses.where('id').notEqual(id).modify((c) => {
      if (c.linkedCourseId === id) delete c.linkedCourseId;
    });
    await db.events.where('courseId').equals(id).modify((e) => void delete e.courseId);
    await db.tasks.filter((t) => t.courseId === id).modify((t) => void delete t.courseId);
  });
}

export async function saveAssessment(db: RoutineDB, a: Assessment) {
  await db.assessments.put({ ...a, updatedAt: nowIso() });
}

/** Moves an assessment and keeps a "postponed from" entry. */
export async function postponeAssessment(db: RoutineDB, id: string, to: ISODate, start?: string, end?: string) {
  const a = await db.assessments.get(id);
  if (!a || (a.date === to && a.start === start)) return;
  const at = nowIso();
  await db.assessments.put({
    ...a,
    date: to,
    start,
    end,
    history: [...a.history, { from: a.date, fromStart: a.start, to, at }],
    updatedAt: at,
  });
}

/** `key` is the class's own key (a second class that day has its own); it defaults to the course and date. */
export async function setAttendance(db: RoutineDB, courseId: string, date: ISODate, status: ClassLog['status'], key = `${courseId}|${date}`) {
  const prev = await db.classLogs.get(key);
  await db.classLogs.put({ ...(prev ?? { key, courseId, date }), status, updatedAt: nowIso() });
}

export async function setClassNote(db: RoutineDB, courseId: string, date: ISODate, note: string, key = `${courseId}|${date}`) {
  const prev = await db.classLogs.get(key);
  await db.classLogs.put({ ...(prev ?? { key, courseId, date }), note: note || undefined, updatedAt: nowIso() });
}

/** A class moved to another day keeps its attendance and note: the log follows it, unless the new day already has one. */
export async function moveClassLog(db: RoutineDB, fromKey: string, courseId: string, toDate: ISODate) {
  const toKey = `${courseId}|${toDate}`;
  if (fromKey === toKey) return;
  await db.transaction('rw', db.classLogs, async () => {
    const prev = await db.classLogs.get(fromKey);
    if (!prev || (await db.classLogs.get(toKey))) return;
    await db.classLogs.put({ ...prev, key: toKey, date: toDate, updatedAt: nowIso() });
    await db.classLogs.delete(fromKey);
  });
}

export async function toggleTask(db: RoutineDB, t: Task) {
  const now = nowIso();
  await db.tasks.put({ ...t, done: !t.done, doneAt: t.done ? undefined : now, updatedAt: now });
}

export const CARRY_OVER = 'carryOver';
/** Missed items the student let go, by agenda id (Today's Missed list). */
export const LET_GO = 'missedLetGo';

/**
 * Moves unfinished tasks whose day has passed onto `today`, if carry-over is on for them. Run on app open and when
 * the date changes; running it twice is harmless. Returns how many moved.
 */
export async function carryOverDue(db: RoutineDB, today: ISODate, lastDay: ISODate): Promise<number> {
  return db.transaction('rw', db.tasks, db.settings, async () => {
    const [prefs, letGo, tasks] = await Promise.all([
      getSetting<unknown>(db, CARRY_OVER, undefined).then(carryOverPrefs),
      getSetting<string[]>(db, LET_GO, []),
      db.tasks.toArray(),
    ]);
    const moved = carryOver({ tasks, today, at: nowIso(), prefs, lastDay, letGo: new Set(letGo) });
    if (moved.length) await db.tasks.bulkPut(moved);
    return moved.length;
  });
}

/** Ticks or unticks one day of a task: that day's log for a repeating task, the task itself otherwise. */
export async function toggleTaskDay(db: RoutineDB, t: Task, date: ISODate | undefined) {
  if (!t.repeat || !date) return toggleTask(db, t);
  const key = taskLogKey(t.id, date);
  const prev = await db.taskLogs.get(key);
  const now = nowIso();
  const done = !prev?.done;
  await db.taskLogs.put({ key, taskId: t.id, date, done, doneAt: done ? now : undefined, updatedAt: now });
}

/**
 * Writes the result of `editTask`: changed tasks, deleted tasks with their day ticks, and ticks that move to the new
 * half of a split series. Returns the ticks it deleted, so an undo can put them back.
 */
export async function applyTaskEdit(db: RoutineDB, r: TaskEditResult): Promise<TaskLog[]> {
  const now = nowIso();
  return db.transaction('rw', [db.tasks, db.taskLogs], async () => {
    await db.tasks.bulkPut(r.put);
    await db.tasks.bulkDelete(r.remove);
    const removed = r.remove.length ? await db.taskLogs.where('taskId').anyOf(r.remove).toArray() : [];
    await db.taskLogs.bulkDelete(removed.map((l) => l.key));
    const m = r.moveLogs;
    if (m) {
      const moving = await db.taskLogs.where('taskId').equals(m.from).filter((l) => l.date >= m.since).toArray();
      await db.taskLogs.bulkDelete(moving.map((l) => l.key));
      await db.taskLogs.bulkPut(moving.map((l) => ({ ...l, key: taskLogKey(m.to, l.date), taskId: m.to, updatedAt: now })));
    }
    return removed;
  });
}

export async function toggleAssessmentDone(db: RoutineDB, a: Assessment) {
  await saveAssessment(db, { ...a, done: !a.done, doneAt: a.done ? undefined : nowIso() });
}

/**
 * Saves the profile and switches to the department's academic calendar for the current trimester. If
 * that calendar isn't available yet, the default (undergraduate) one stays active; returns whether the
 * department's own calendar was found.
 */
export async function saveProfile(db: RoutineDB, profile: Profile): Promise<{ calendarFound: boolean }> {
  const dept = findDepartment(CATALOG, profile.departmentId);
  const wanted = dept ? calendarIdFor(dept, CURRENT_TRIMESTER_CODE) : DEFAULT_TRIMESTER_ID;
  const calendarFound = !!(await latestCalendar(db, wanted));
  await db.transaction('rw', db.settings, async () => {
    await setSetting(db, 'profile', profile);
    await setSetting(db, 'activeTrimester', calendarFound ? wanted : DEFAULT_TRIMESTER_ID);
  });
  return { calendarFound };
}
