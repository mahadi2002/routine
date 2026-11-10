/**
 * Phone notifications (push): which reminders to send and when, from the same reminder settings as the calendar
 * feed. The device works these out for the next days and uploads them encrypted. Pure: no UI or storage imports.
 */
import type { AgendaItem } from './agenda';
import { isDeadline } from './deadlines';
import { addDays, formatDate, formatTime } from './dates';
import type { ReminderKind, ReminderPrefs } from './reminders';
import type { Course } from './types';

export interface PushNote {
  /** When to show it, as an instant (ISO, UTC). */
  sendAt: string;
  title: string;
  body: string;
  /** The page a tap opens (#/…). */
  url: string;
  /** A later note with the same tag replaces an earlier one on the phone. */
  tag: string;
  /** How long the push service may keep it if the phone is offline, in seconds. */
  ttl: number;
}

/** Dhaka wall-clock time to an instant: Asia/Dhaka is UTC+6 all year. */
const instant = (date: string, hm: string) => new Date(`${date}T${hm}:00+06:00`).getTime();

function kindOf(i: AgendaItem): ReminderKind {
  if (i.kind === 'official') return isDeadline(i.title) ? 'deadline' : 'official';
  return i.kind === 'class' ? 'class' : i.kind === 'assessment' ? 'assessment' : i.kind === 'task' ? 'task' : 'event';
}

const lead = (m: number) => (m === 0 ? 'now' : m % 1440 === 0 ? (m === 1440 ? 'tomorrow' : `in ${m / 1440} days`) : m % 60 === 0 ? `in ${m / 60} h` : `in ${m} min`);

/**
 * The notes to send between `now` and `until` (instants, ms). All-day items follow the calendar feed: a reminder of a
 * day or more at 8 PM the evening(s) before, otherwise 8 AM on the day. Soonest first, at most `max`.
 */
export function planPush(items: readonly AgendaItem[], courses: readonly Course[], prefs: ReminderPrefs, now: number, until: number, max = 150): PushNote[] {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const out: PushNote[] = [];
  for (const i of items) {
    if (i.done) continue;
    const kind = kindOf(i);
    const course = i.courseId ? byId.get(i.courseId) : undefined;
    const name = i.kind === 'class' ? (course ? `${course.code} ${course.title}` : i.title) : course && i.kind === 'assessment' ? `${course.code}: ${i.title}` : i.title;
    const url = i.kind === 'class' || i.kind === 'assessment' ? (course ? `#/courses/${course.id}` : '#/today') : i.kind === 'task' ? '#/tasks' : '#/today';
    for (const m of new Set(prefs[kind])) {
      let at: number;
      let body: string;
      if (i.start) {
        at = instant(i.date, i.start) - m * 60_000;
        body = [`${m === 0 ? 'Now' : lead(m).replace(/^in/, 'In').replace(/^tomorrow/, 'Tomorrow')}, ${formatTime(i.start)}`, i.room ? `Room ${i.room}` : ''].filter(Boolean).join(' · ');
      } else {
        const days = Math.floor(m / 1440);
        // A deadline counts by its last day (as on Today); anything else by the day it starts. The note names that day.
        const day = kind === 'deadline' ? (i.endDate ?? i.date) : (i.firstDate ?? i.date);
        at = days >= 1 ? instant(addDays(day, -days), '20:00') : instant(day, '08:00');
        body = days >= 1 ? `${days === 1 ? 'Tomorrow' : `In ${days} days`}: ${formatDate(day, { weekday: true })}` : `Today: ${formatDate(day, { weekday: true })}`;
      }
      if (at < now || at > until) continue;
      out.push({ sendAt: new Date(at).toISOString(), title: name, body, url, tag: `${i.id}:${m}`, ttl: i.kind === 'class' ? 1800 : 6 * 3600 });
    }
  }
  return out.sort((a, b) => a.sendAt.localeCompare(b.sendAt)).slice(0, max);
}
