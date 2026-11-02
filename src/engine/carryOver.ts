/**
 * Carry-over: unfinished tasks move to today instead of going to Missed. Pure: no UI or storage imports.
 *
 * Off by default. Only the student's own one-off tasks move (repeating tasks, assessments and official dates never
 * do). A task moves once its last day has passed without a tick; deadlines keep their time, periods keep their hours
 * and spans keep their length. Every move is kept on the task (`moves`), so it can say "moved from Tue".
 */
import { addDays, diffDays, formatDate, maxDate, WEEKDAY_SHORT, weekdayOf } from './dates';
import type { CalendarVersion, ISODate, PostponeEntry, Task } from './types';

/** The Settings value: whether it's on, and since when (tasks already overdue then stay in Missed). */
export interface CarryOverPrefs {
  on: boolean;
  since?: ISODate;
}

/** How many moves a task keeps; older ones drop off. */
export const MAX_MOVES = 10;

/** Reads the stored setting, defaulting to off. */
export function carryOverPrefs(v: unknown): CarryOverPrefs {
  if (!v || typeof v !== 'object') return { on: false };
  const o = v as Partial<CarryOverPrefs>;
  return { on: o.on === true, since: typeof o.since === 'string' ? o.since : undefined };
}

/** The trimester's last day: the end of classes or of the final exams, whichever is later. */
export function termLastDay(cal: Pick<CalendarVersion, 'classesEnd' | 'rules'>): ISODate {
  let last = cal.classesEnd;
  for (const r of cal.rules) if (r.type === 'EXAM_WINDOW' && r.exam === 'FINAL') last = maxDate(last, r.end ?? r.start);
  return last;
}

/** Whether this task follows carry-over: its own choice if it has one, otherwise the setting. */
export function carries(t: Pick<Task, 'carryOver'>, prefs: CarryOverPrefs): boolean {
  return t.carryOver ?? prefs.on;
}

/** The task moved so its last day is `today`, with the move recorded. Timing, times and span length are kept. */
export function carryTask(t: Task, today: ISODate, at: string): Task {
  const from = t.due!;
  const shift = diffDays(today, from);
  const timing = t.timing?.mode === 'span' ? { ...t.timing, from: addDays(t.timing.from, shift) } : t.timing;
  const move: PostponeEntry = { from, to: today, at };
  return { ...t, due: today, timing, moves: [...(t.moves ?? []), move].slice(-MAX_MOVES), updatedAt: at };
}

export interface CarryOverInput {
  tasks: readonly Task[];
  today: ISODate;
  /** ISO timestamp for the moves and `updatedAt`. */
  at: string;
  prefs: CarryOverPrefs;
  /** After the trimester's last day nothing moves. */
  lastDay: ISODate;
  /** Agenda ids the student let go from Missed (`task:<id>`); those stay put. */
  letGo?: ReadonlySet<string>;
}

/** The tasks that move today, already moved. Running it again the same day changes nothing. */
export function carryOver({ tasks, today, at, prefs, lastDay, letGo }: CarryOverInput): Task[] {
  if (today > lastDay) return [];
  return tasks
    .filter((t) => {
      // A repeating task's `due` is its first day and each day is ticked on its own, so it never moves.
      if (t.repeat || t.done || !t.due || t.due >= today || !carries(t, prefs)) return false;
      if (letGo?.has(`task:${t.id}`)) return false;
      // Turning the setting on doesn't sweep up everything already overdue; a task set to move itself always does.
      return t.carryOver === true || !prefs.since || t.due >= prefs.since;
    })
    .map((t) => carryTask(t, today, at));
}

/** The task's latest move onto `today`, if it moved here. */
export function movedOnto(t: Pick<Task, 'moves'>, today: ISODate): PostponeEntry | undefined {
  const last = t.moves?.at(-1);
  return last?.to === today ? last : undefined;
}

/** "yesterday", the weekday ("Thu") within the last week, or the date ("3 Nov") before that. */
export function movedFromLabel(from: ISODate, today: ISODate): string {
  const days = diffDays(today, from);
  return days === 1 ? 'yesterday' : days < 7 ? WEEKDAY_SHORT[weekdayOf(from)] : formatDate(from);
}

/** The quiet note on Today ("2 tasks moved from yesterday"), or null when nothing unfinished moved here today. */
export function carriedNote(tasks: readonly Task[], today: ISODate): string | null {
  const moved = tasks.filter((t) => !t.done && t.due === today).map((t) => movedOnto(t, today)).filter((m) => !!m);
  if (!moved.length) return null;
  const n = `${moved.length} task${moved.length === 1 ? '' : 's'}`;
  const froms = new Set(moved.map((m) => m.from));
  return froms.size === 1 ? `${n} moved from ${movedFromLabel(moved[0]!.from, today)}` : `${n} moved to today`;
}
