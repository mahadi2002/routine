import { isDeadline } from '../engine/deadlines';
import type { AgendaItem } from '../engine/agenda';
import { addDays } from '../engine/dates';
import { assessmentLabel } from '../engine/eventTypes';
import { triggers, type ReminderKind, type ReminderPrefs } from '../engine/reminders';
import { expandWeekly, sessionBounds } from '../engine/schedule';
import type { CalendarVersion, ClassOccurrence, Course, EventTypeStyle, ISODate, Weekday } from '../engine/types';

/** RFC 5545 export. Pure: no DOM. Class sessions become one series each (RRULE + EXDATE + RDATE). */

const BYDAY: Record<Weekday, string> = { SAT: 'SA', SUN: 'SU', MON: 'MO', TUE: 'TU', WED: 'WE', THU: 'TH', FRI: 'FR' };
const TZID = 'Asia/Dhaka';

export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([,;])/g, '\\$1');
}

/** Folds lines longer than 75 octets (RFC 5545 §3.1). */
export function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length ? 74 : 75;
    if (curLen + n > limit) {
      out.push(cur);
      cur = '';
      curLen = 0;
    }
    cur += ch;
    curLen += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const d8 = (d: ISODate) => d.replace(/-/g, '');
const local = (d: ISODate, t: string) => `${d8(d)}T${t.replace(':', '')}00`;

/** Dhaka is UTC+6 all year. */
function utcStamp(d: ISODate, t: string): string {
  const [h, m] = t.split(':').map(Number) as [number, number];
  const ms = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), h - 6, m);
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export interface IcsInput {
  calendar: CalendarVersion;
  courses: readonly Course[];
  types: readonly EventTypeStyle[];
  /** Filtered items to export. */
  items: readonly AgendaItem[];
  showRoom: boolean;
  showTeacher: boolean;
  calName?: string;
  now?: Date;
  /** Alerts per kind of item; none when absent. Done items never get one. */
  reminders?: ReminderPrefs;
}

export function buildIcs(input: IcsInput): string {
  const stamp = (input.now ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const courses = new Map(input.courses.map((c) => [c.id, c]));
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//routine//Routine trimester planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(input.calName ?? 'রুটিন')}`,
    `X-WR-TIMEZONE:${TZID}`,
    'BEGIN:VTIMEZONE',
    `TZID:${TZID}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0600',
    'TZOFFSETTO:+0600',
    'TZNAME:+06',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
  const alarms = (kind: ReminderKind, allDay: boolean, summary: string) =>
    triggers(input.reminders?.[kind] ?? [], allDay).flatMap((tr) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(summary)}`, `TRIGGER:${tr}`, 'END:VALARM']);
  const ev = (props: string[], alarm: string[] = []) => lines.push('BEGIN:VEVENT', `DTSTAMP:${stamp}`, ...props, ...alarm, 'END:VEVENT');
  const location = (room?: string) => (input.showRoom && room ? [`LOCATION:${escapeText(room)}`] : []);
  const classDesc = (c?: Course) => (input.showTeacher && c?.teacher ? [`DESCRIPTION:${escapeText(`Teacher: ${c.teacher}`)}`] : []);

  // Classes: one series per session.
  const classes = input.items.filter((i) => i.kind === 'class' && i.occurrence).map((i) => i.occurrence!);
  const bySession = new Map<string, ClassOccurrence[]>();
  for (const o of classes) {
    const k = `${o.courseId}|${o.sessionId ?? `extra:${o.extraId}`}`;
    bySession.set(k, [...(bySession.get(k) ?? []), o]);
  }
  for (const [k, occs] of bySession) {
    const course = courses.get(occs[0]!.courseId);
    const session = course?.sessions.find((s) => s.id === occs[0]!.sessionId);
    const name = course ? `${course.code} ${course.title}` : 'Class';
    const summary = `SUMMARY:${escapeText(name)}`;
    const classAlarm = alarms('class', false, name);
    const single = (o: ClassOccurrence) =>
      ev([
        `UID:${o.courseId}-${o.extraId ?? o.sessionId}-${d8(o.baseDate)}@routine`,
        `DTSTART;TZID=${TZID}:${local(o.date, o.start)}`,
        `DTEND;TZID=${TZID}:${local(o.date, o.end)}`,
        summary,
        ...location(o.room),
        ...classDesc(course),
        'CATEGORIES:Class',
      ], classAlarm);
    if (!session) {
      occs.forEach(single);
      continue;
    }
    const regular = occs.filter((o) => !o.movedBy && o.start === session.start && o.end === session.end && (o.room ?? '') === (session.room ?? ''));
    const irregular = occs.filter((o) => !regular.includes(o));
    irregular.forEach(single);
    if (!regular.length) continue;
    const dates = regular.map((o) => o.date).sort();
    const [lo, hi] = sessionBounds(session, input.calendar);
    const from = dates[0]! > lo ? dates[0]! : lo;
    const to = dates.at(-1)! < hi ? dates.at(-1)! : hi;
    const base = expandWeekly(session.days, from, to);
    const have = new Set(dates);
    const baseSet = new Set(base);
    const exdates = base.filter((d) => !have.has(d));
    const rdates = dates.filter((d) => !baseSet.has(d));
    const first = base[0] ?? dates[0]!;
    const props = [
      `UID:${k.replace('|', '-')}@routine`,
      `DTSTART;TZID=${TZID}:${local(first, session.start)}`,
      `DTEND;TZID=${TZID}:${local(first, session.end)}`,
      summary,
      ...location(session.room),
      ...classDesc(course),
      'CATEGORIES:Class',
    ];
    if (base.length) {
      props.push(`RRULE:FREQ=WEEKLY;WKST=SA;BYDAY=${session.days.map((d) => BYDAY[d]).join(',')};UNTIL=${utcStamp(base.at(-1)!, '23:59')}`);
      if (exdates.length) props.push(`EXDATE;TZID=${TZID}:${exdates.map((d) => local(d, session.start)).join(',')}`);
      if (rdates.length) props.push(`RDATE;TZID=${TZID}:${rdates.map((d) => local(d, session.start)).join(',')}`);
    } else if (rdates.length > 1) {
      // No weekly date left in range (e.g. only makeups): first date is DTSTART, the rest RDATE.
      props.push(`RDATE;TZID=${TZID}:${rdates.slice(1).map((d) => local(d, session.start)).join(',')}`);
    }
    ev(props, classAlarm);
  }

  for (const it of input.items) {
    if (it.kind === 'class') continue;
    const course = it.courseId ? courses.get(it.courseId) : undefined;
    let title = it.title;
    if (it.kind === 'assessment') {
      title = `${assessmentLabel(it.typeId, course?.kind ?? 'theory', input.types)}${course ? ` ${course.code}` : ''}${it.title ? `: ${it.title}` : ''}`;
    } else if (it.kind === 'task') title = `Task: ${it.title}`;
    const when = it.start
      ? [`DTSTART;TZID=${TZID}:${local(it.date, it.start)}`, `DTEND;TZID=${TZID}:${local(it.date, it.end ?? addMinutes(it.start, it.kind === 'task' ? 15 : 60))}`]
      : [`DTSTART;VALUE=DATE:${d8(it.firstDate ?? it.date)}`, `DTEND;VALUE=DATE:${d8(addDays(it.endDate ?? it.date, 1))}`];
    const kind: ReminderKind = it.kind === 'official' ? (isDeadline(it.title) ? 'deadline' : 'official') : it.kind === 'assessment' ? 'assessment' : it.kind === 'task' ? 'task' : 'event';
    ev(
      [
        `UID:${it.id.replace(/[^A-Za-z0-9-]/g, '-')}@routine`,
        ...when,
        `SUMMARY:${escapeText(it.done ? `✓ ${title}` : title)}`,
        ...location(it.room),
        `CATEGORIES:${it.kind === 'official' ? 'Official' : it.kind === 'assessment' ? 'Assessment' : it.kind === 'task' ? 'Task' : 'Event'}`,
      ],
      it.done ? [] : alarms(kind, !it.start, title),
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

function addMinutes(t: string, n: number): string {
  const [h, m] = t.split(':').map(Number) as [number, number];
  const total = Math.min(h * 60 + m + n, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
