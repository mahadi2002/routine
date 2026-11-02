/**
 * Repeating tasks ("Study 1 hour, every day"). Pure: no UI or storage imports.
 *
 * A repeating task stores a rule, not a list of dates: it happens on `repeat.days` from `due` (its first day)
 * until `repeat.until`, minus `exdates`. Each day is ticked on its own, in a `TaskLog` keyed by (taskId, date).
 * The task's own `done` stays false. Only deadline and time-period tasks repeat; a span already covers many days.
 */
import { addDays, diffDays, formatDate, isISODate, WEEK, WEEKDAY_SHORT } from './dates';
import type { EditScope, IdGen } from './edits';
import { expandWeekly } from './schedule';
import { isMissed } from './taskTiming';
import type { HM, ISODate, Repeat, Task, TaskLog, TaskTiming, Weekday } from './types';

/** Bangladesh's working week (Friday and Saturday are the weekend). */
export const WORK_WEEK: readonly Weekday[] = ['SUN', 'MON', 'TUE', 'WED', 'THU'];

export type RepeatChoice = 'none' | 'daily' | 'weekly' | 'weekdays';

const sameSet = (a: readonly Weekday[], b: readonly Weekday[]) => a.length === b.length && a.every((d) => b.includes(d));

/** Which of the form's choices a stored rule reads as. */
export function repeatChoice(repeat: Repeat | undefined): RepeatChoice {
  if (!repeat) return 'none';
  if (sameSet(repeat.days, WEEK)) return 'daily';
  if (sameSet(repeat.days, WORK_WEEK)) return 'weekdays';
  return 'weekly';
}

/** The weekdays a choice repeats on; "weekly" uses the days the student picked. */
export function repeatDays(choice: RepeatChoice, picked: readonly Weekday[]): Weekday[] {
  if (choice === 'daily') return [...WEEK];
  if (choice === 'weekdays') return [...WORK_WEEK];
  if (choice === 'weekly') return WEEK.filter((d) => picked.includes(d));
  return [];
}

/** "Every day until 20 Dec", "Every weekday (Sun–Thu) until …", "Every Sat, Tue until …". */
export function repeatLabel(repeat: Repeat, withUntil = true): string {
  const choice = repeatChoice(repeat);
  const what =
    choice === 'daily' ? 'Every day' : choice === 'weekdays' ? 'Every weekday (Sun–Thu)' : `Every ${repeat.days.map((d) => WEEKDAY_SHORT[d]).join(', ')}`;
  return withUntil ? `${what} until ${formatDate(repeat.until)}` : what;
}

/** Checks a repeat rule before saving; returns a message for the student, or null. */
export function repeatError(due: ISODate | undefined, timing: TaskTiming, repeat: Repeat | undefined): string | null {
  if (!repeat) return null;
  if (timing.mode === 'span') return 'A from – to task can’t repeat. Use a deadline or a time period.';
  if (!due || !isISODate(due)) return 'Pick the first day for a repeating task.';
  if (!repeat.days.length) return 'Pick at least one day to repeat on.';
  if (!isISODate(repeat.until) || repeat.until < due) return 'The repeat must end on or after the first day.';
  return null;
}

export const taskLogKey = (taskId: string, date: ISODate) => `${taskId}|${date}`;

/** Days a task happens on in [from, to]: its due day, or every day of its repeat. Undated tasks have none. */
export function taskDates(t: Pick<Task, 'due' | 'repeat' | 'exdates'>, from: ISODate, to: ISODate): ISODate[] {
  if (!t.due) return [];
  if (!t.repeat) return t.due >= from && t.due <= to ? [t.due] : [];
  const start = t.due > from ? t.due : from;
  const until = t.repeat.until < to ? t.repeat.until : to;
  const ex = new Set(t.exdates ?? []);
  return expandWeekly(t.repeat.days, start, until).filter((d) => !ex.has(d));
}

/** Whether one day of a task is done: the day's log for a repeating task, the task itself otherwise. */
export function isDoneOn(t: Pick<Task, 'id' | 'done' | 'repeat'>, date: ISODate | undefined, logs: ReadonlyMap<string, TaskLog>): boolean {
  if (!t.repeat || !date) return t.done;
  return logs.get(taskLogKey(t.id, date))?.done ?? false;
}

/** One line in the task list: a task, or one day of a repeating task. */
export interface TaskRow {
  task: Task;
  /** The day this row is for (undefined for undated tasks). */
  date?: ISODate;
  done: boolean;
  doneAt?: string;
  missed: boolean;
}

/** How many days back the list keeps ticked days of a repeating task. */
const DONE_DAYS = 7;

/**
 * The task list's lines for one task. A plain task is one line. A repeating task shows every missed day,
 * the days ticked in the last week, and the next open day, so the list doesn't fill up with a whole trimester.
 */
export function taskRows(t: Task, logs: ReadonlyMap<string, TaskLog>, today: ISODate, now: HM): TaskRow[] {
  if (!t.repeat || !t.due) return [{ task: t, date: t.due, done: t.done, doneAt: t.doneAt, missed: isMissed(t, today, now) }];
  const rows: TaskRow[] = [];
  const doneFrom = addDays(today, -(DONE_DAYS - 1));
  for (const date of taskDates(t, t.due, t.repeat.until)) {
    const log = logs.get(taskLogKey(t.id, date));
    const done = log?.done ?? false;
    const missed = isMissed({ ...t, due: date, done }, today, now);
    if (missed) rows.push({ task: t, date, done, missed });
    else if (done) {
      if (date >= doneFrom) rows.push({ task: t, date, done, doneAt: log?.doneAt, missed });
    } else if (date >= today) {
      rows.push({ task: t, date, done, missed });
      break;
    }
  }
  return rows;
}

export type TaskPatch = Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt'>>;

export interface TaskEditResult {
  /** Tasks to write (new or changed). */
  put: Task[];
  /** Task ids to delete. */
  remove: string[];
  /** Day logs on or after `since` move from one task to another (a "this and following" split). */
  moveLogs?: { from: string; to: string; since: ISODate };
}

const defaultId: IdGen = () => crypto.randomUUID();

/** A repeating task never carries a whole-task tick (its days are ticked in logs); a plain one has no skipped days. */
function settle(t: Task): Task {
  return t.repeat ? { ...t, done: false, doneAt: undefined } : { ...t, exdates: undefined };
}

/**
 * Edit or delete one day (`date`) of a task, Google-Calendar style, like `editEvent`. For a plain task every scope
 * is "all". `log` is that day's log, so a day split off by "this one" keeps its tick.
 */
export function editTask(
  t: Task,
  date: ISODate,
  patch: TaskPatch | 'delete',
  scope: EditScope,
  now: string,
  newId: IdGen = defaultId,
  log?: TaskLog,
): TaskEditResult {
  if (!t.repeat || !t.due || scope === 'all' || (scope === 'following' && date <= t.due)) {
    if (patch === 'delete') return { put: [], remove: [t.id] };
    // The form shows the day that was opened: moving that day moves the whole series by as many days.
    const next: Task = { ...t, ...patch, updatedAt: now };
    if (t.repeat && t.due && patch.repeat && patch.due) next.due = addDays(t.due, diffDays(patch.due, date));
    return { put: [settle(next)], remove: [] };
  }
  if (scope === 'one') {
    const series: Task = { ...t, exdates: [...(t.exdates ?? []), date], updatedAt: now };
    if (patch === 'delete') return { put: [series], remove: [] };
    const single: Task = {
      ...t,
      ...patch,
      id: newId(),
      due: patch.due ?? date,
      repeat: undefined,
      exdates: undefined,
      done: log?.done ?? false,
      doneAt: log?.done ? log.doneAt : undefined,
      createdAt: now,
      updatedAt: now,
    };
    return { put: [series, single], remove: [] };
  }
  // following
  const before: Task = { ...t, repeat: { ...t.repeat, until: addDays(date, -1) }, updatedAt: now };
  if (patch === 'delete') return { put: [before], remove: [] };
  const id = newId();
  const repeat = 'repeat' in patch ? patch.repeat : t.repeat;
  const after: Task = settle({
    ...t,
    ...patch,
    id,
    due: patch.due ?? date,
    repeat,
    exdates: repeat ? (t.exdates ?? []).filter((d) => d >= date) : undefined,
    done: repeat ? false : (log?.done ?? false),
    doneAt: repeat || !log?.done ? undefined : log.doneAt,
    createdAt: now,
    updatedAt: now,
  });
  return { put: [before, after], remove: [], moveLogs: repeat ? { from: t.id, to: id, since: date } : undefined };
}
