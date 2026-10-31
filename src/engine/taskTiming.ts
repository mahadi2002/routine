/**
 * When a task happens and whether it was missed. Pure: no UI or storage imports.
 *
 * Three ways to time a task (a task's `due` is always its last day, so lists and exports keep working):
 * - deadline: due by a day, optionally by a time ("Submit by Thu 23:59");
 * - period: a block of time on one day ("Study 4–6 pm on Sat");
 * - span: worked on from one day to another ("Project, 2–15 Nov").
 */
import { diffDays, hmToMinutes } from './dates';
import type { AgendaItem } from './agenda';
import type { Assessment, HM, ISODate, Task, TaskTiming } from './types';

export type { TaskTiming };

export function timingOfTask(t: Pick<Task, 'timing'>): TaskTiming {
  return t.timing ?? { mode: 'deadline' };
}

/** The moment a task is over: the deadline time, the period's end, or the end of the due day. */
function endsAt(t: Pick<Task, 'due' | 'dueTime' | 'timing'>): { date: ISODate; time: HM } | undefined {
  if (!t.due) return undefined;
  const timing = timingOfTask(t);
  if (timing.mode === 'period') return { date: t.due, time: timing.end };
  return { date: t.due, time: t.dueTime ?? '23:59' };
}

/** Over and not done. Undated tasks can't be missed. */
export function isMissed(t: Pick<Task, 'due' | 'dueTime' | 'timing' | 'done'>, today: ISODate, now: HM): boolean {
  if (t.done) return false;
  const end = endsAt(t);
  if (!end) return false;
  return end.date < today || (end.date === today && hmToMinutes(end.time) < hmToMinutes(now));
}

/** An assessment (CT, assignment…) is missed when its day has passed and it was never marked done. */
export function isAssessmentMissed(a: Pick<Assessment, 'date' | 'end' | 'done'>, today: ISODate, now: HM): boolean {
  if (a.done) return false;
  return a.date < today || (a.date === today && !!a.end && hmToMinutes(a.end) < hmToMinutes(now));
}

/** For a span task: how far through it today is (0 before it starts, 1 on or after the last day). */
export function spanProgress(t: Pick<Task, 'due' | 'timing'>, today: ISODate): number | undefined {
  const timing = timingOfTask(t);
  if (timing.mode !== 'span' || !t.due) return undefined;
  const total = diffDays(t.due, timing.from) + 1;
  const gone = diffDays(today, timing.from) + 1;
  return Math.min(1, Math.max(0, gone / total));
}

/** Checks a timing before saving; returns a message for the student, or null. */
export function timingError(due: ISODate | undefined, timing: TaskTiming): string | null {
  if (timing.mode === 'period') {
    if (!due) return 'Pick the day for this time.';
    if (hmToMinutes(timing.start) >= hmToMinutes(timing.end)) return 'The end time must be after the start time.';
  }
  if (timing.mode === 'span') {
    if (!due) return 'Pick the last day.';
    if (timing.from > due) return 'The first day must be on or before the last day.';
  }
  return null;
}

/** Assessments the student hands in, so they can be missed; CTs and exams are sat, not submitted. */
export const DELIVERABLES: ReadonlySet<string> = new Set(['assignment', 'presentation', 'project', 'labtask']);

/** A task or hand-in on the agenda whose time has passed without being marked done. */
export function isMissedItem(
  it: Pick<AgendaItem, 'kind' | 'typeId' | 'date' | 'start' | 'end' | 'done'>,
  today: ISODate,
  now: HM,
): boolean {
  if (it.done) return false;
  if (it.kind !== 'task' && !(it.kind === 'assessment' && DELIVERABLES.has(it.typeId))) return false;
  if (it.date < today) return true;
  const over = it.end ?? it.start;
  return it.date === today && !!over && hmToMinutes(over) < hmToMinutes(now);
}
