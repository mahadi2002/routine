import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { RoutineDB } from '../db/db';
import { carryOverDue, DEFAULT_TRIMESTER_ID, eventTypes, latestCalendar, seed } from '../db/repo';
import { termLastDay } from '../engine/carryOver';
import type { Profile } from '../engine/profile';
import type { Layers } from '../engine/agenda';
import { classClashes, detectConflicts, type ClassClash, type Conflict } from '../engine/conflicts';
import { todayInDhaka } from '../engine/dates';
import { DEFAULT_EVENT_TYPES } from '../engine/eventTypes';
import { seenKey } from '../sync/calendars';
import { generateSchedule, type CourseSchedule } from '../engine/schedule';
import type {
  Assessment,
  CalendarVersion,
  Category,
  ClassLog,
  Course,
  CustomEvent,
  EventTypeId,
  EventTypeStyle,
  Task,
  TaskLog,
} from '../engine/types';

export interface AppData {
  db: RoutineDB;
  calendar: CalendarVersion;
  trimesterName: string;
  courses: Course[];
  courseById: Map<string, Course>;
  assessments: Assessment[];
  events: CustomEvent[];
  tasks: Task[];
  /** Ticks for the days of repeating tasks, by `taskLogKey`. */
  taskLogs: Map<string, TaskLog>;
  categories: Category[];
  categoryById: Map<string, Category>;
  logs: Map<string, ClassLog>;
  types: EventTypeStyle[];
  typeById: Map<EventTypeId, EventTypeStyle>;
  schedule: CourseSchedule;
  conflicts: Conflict[];
  /** Courses that meet at the same time on the same weekday. */
  clashes: ClassClash[];
  layers: Layers;
  today: string;
  /** All locally known versions of the active trimester's calendar, newest first. */
  calendarHistory: CalendarVersion[];
  /** Calendar version the student has acknowledged (undefined before the first run). */
  seenCalendarVersion?: number;
  /** Undefined until the student fills in the profile step. */
  profile?: Profile;
}

const DataCtx = createContext<AppData | null>(null);

export function useData(): AppData {
  const v = use(DataCtx);
  if (!v) throw new Error('useData outside DataProvider');
  return v;
}

/** Re-renders when the Dhaka date changes (app left open overnight). */
function useToday(): string {
  const [today, setToday] = useState(() => todayInDhaka());
  useEffect(() => {
    const id = setInterval(() => setToday(todayInDhaka()), 60_000);
    return () => clearInterval(id);
  }, []);
  return today;
}

export function DataProvider({ db, children }: { db: RoutineDB; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    seed(db).then(
      () => setReady(true),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [db]);

  const today = useToday();
  const snapshot = useLiveQuery(async () => {
    if (!ready) return undefined;
    const active = ((await db.settings.get('activeTrimester'))?.value as string | undefined) ?? DEFAULT_TRIMESTER_ID;
    const [calendar, trimester, courses, assessments, events, tasks, taskLogs, categories, logs, types, layerSettings] = await Promise.all([
      latestCalendar(db, active),
      db.trimesters.get(active),
      db.courses.where('trimesterId').equals(active).toArray(),
      db.assessments.toArray(),
      db.events.toArray(),
      db.tasks.toArray(),
      db.taskLogs.toArray(),
      db.categories.toArray(),
      db.classLogs.toArray(),
      eventTypes(db),
      db.settings.bulkGet(['showOfficial', 'showTasks', seenKey(active), 'profile']),
    ]);
    const history = await db.calendarVersions.where('trimesterId').equals(active).toArray();
    return { calendar, trimester, courses, assessments, events, tasks, taskLogs, categories, logs, types, layerSettings, history };
  }, [db, ready]);

  const value = useMemo((): AppData | null => {
    if (!snapshot?.calendar) return null;
    const { calendar, courses, categories, types } = snapshot;
    const courseIds = new Set(courses.map((c) => c.id));
    const assessments = snapshot.assessments.filter((a) => courseIds.has(a.courseId));
    const [showOfficial, showTasks, seen, profile] = snapshot.layerSettings;
    return {
      db,
      calendar,
      trimesterName: snapshot.trimester?.name ?? '',
      courses: [...courses].sort((a, b) => a.code.localeCompare(b.code)),
      courseById: new Map(courses.map((c) => [c.id, c])),
      assessments,
      events: snapshot.events,
      tasks: snapshot.tasks,
      taskLogs: new Map(snapshot.taskLogs.map((l) => [l.key, l])),
      categories,
      categoryById: new Map(categories.map((c) => [c.id, c])),
      logs: new Map(snapshot.logs.map((l) => [l.key, l])),
      types: types.length ? types : [...DEFAULT_EVENT_TYPES],
      typeById: new Map(types.map((t) => [t.id, t])),
      schedule: generateSchedule(courses, calendar),
      conflicts: detectConflicts(calendar, courses, assessments, types),
      clashes: classClashes(courses),
      layers: {
        hiddenCourseIds: courses.filter((c) => c.hidden).map((c) => c.id),
        hiddenCategoryIds: categories.filter((c) => c.hidden).map((c) => c.id),
        showOfficial: (showOfficial?.value as boolean | undefined) ?? true,
        showTasks: (showTasks?.value as boolean | undefined) ?? true,
      },
      today,
      calendarHistory: [...snapshot.history].sort((a, b) => b.version - a.version),
      seenCalendarVersion: seen?.value as number | undefined,
      profile: profile?.value as Profile | undefined,
    };
  }, [snapshot, db, today]);

  // Unfinished tasks move onto today if the student turned that on: when the app opens and when the date changes.
  const lastDay = snapshot?.calendar ? termLastDay(snapshot.calendar) : undefined;
  useEffect(() => {
    if (lastDay) carryOverDue(db, today, lastDay).catch((e: unknown) => console.error('Carry-over failed', e));
  }, [db, today, lastDay]);

  if (error) {
    return (
      <p role="alert" className="p-6">
        Could not open local storage: {error}. Private browsing can block it; try a normal window.
      </p>
    );
  }
  if (!value) return <p className="p-6 text-slate-500" aria-busy="true">Loading…</p>;
  return <DataCtx value={value}>{children}</DataCtx>;
}
