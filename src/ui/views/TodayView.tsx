import { BookOpen, Check, Clock, MapPin, Moon, Plus, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { addDays, formatDate, formatTime, nowHMInDhaka } from '../../engine/dates';
import { removalOn } from '../../engine/schedule';
import { attendanceAlerts, classPlace, countdown, daysAway, dueSoon, nextClass } from '../../engine/today';
import type { AgendaItem } from '../../engine/agenda';
import type { HM } from '../../engine/types';
import { setAttendance } from '../../db/repo';
import { useActions } from '../actions';
import { Empty } from '../components';
import { DataSafetyNotice } from '../dataSafety';
import { useData, type AppData } from '../data';
import { AttendanceMeter } from '../details';
import { Icon } from '../icons';
import { courseColor, ItemRow, styleOf } from '../items';
import { DayList, useItems, ViewHeader } from './shared';

/** Dhaka `HH:mm`, refreshed every 30 seconds for the countdown. */
function useNow(): HM {
  const [now, setNow] = useState(() => nowHMInDhaka());
  useEffect(() => {
    const id = setInterval(() => setNow(nowHMInDhaka()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function TodayView() {
  const data = useData();
  const actions = useActions();
  const today = data.today;
  const now = useNow();
  const todays = useItems(today, today, true);
  const soonItems = useItems(today, addDays(today, 14));
  const pastItems = useItems(data.calendar.classesStart, addDays(today, -1));
  const overdue = pastItems.filter((i) => i.kind === 'task' && !i.done);
  const hidden = new Set(data.layers.hiddenCourseIds);
  const next = nextClass(
    data.schedule.occurrences.filter((o) => !hidden.has(o.courseId)),
    today,
    now,
  );
  const classes = todays.filter((i) => i.kind === 'class');
  const others = todays.filter((i) => i.kind !== 'class');
  const due = dueSoon(soonItems, today);
  const alerts = attendanceAlerts(data.courses, data.schedule.occurrences, data.logs, today);
  const off = removalOn(data.calendar, today);
  const conflicts = data.conflicts.filter((c) => c.date >= today);

  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Today" sub={`${formatDate(today, { weekday: true, year: true })} · ${data.trimesterName}`} />
      {!data.courses.length && (
        <Empty icon={BookOpen} title="Add your courses">
          <p>Enter each course once. রুটিন fills in every class of the trimester from the official academic calendar.</p>
          <button type="button" className="btn btn-primary mt-3" onClick={() => actions.show({ kind: 'course' })}>
            <Icon icon={Plus} /> Add course
          </button>
        </Empty>
      )}
      {data.courses.length > 0 && <DataSafetyNotice />}
      {conflicts.length > 0 && (
        <section aria-label="Warnings" className="flex flex-col gap-2">
          {conflicts.map((c) => (
            <p key={c.id} role="alert" className="wrap-safe rounded-lg bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
              <Icon icon={TriangleAlert} className="mr-1 inline align-[-3px]" /> {c.message}
            </p>
          ))}
        </section>
      )}
      {off && (
        <p className="card pad">
          <Icon icon={Moon} className="mr-1 inline align-[-3px]" /> No classes today: {off.title}
          {off.tentative ? ' (tentative)' : ''}.
        </p>
      )}
      {next && <NextClassCard next={next} now={now} data={data} />}

      <div className="grid min-w-0 gap-[var(--space)] lg:grid-cols-2">
        <section aria-labelledby="today-h" className="min-w-0">
          <h2 id="today-h" className="h2 mb-2">
            Today's classes
          </h2>
          {classes.length ? (
            <ul className="flex min-w-0 flex-col gap-2">
              {classes.map((it) => (
                <li key={it.id} className="min-w-0">
                  <ClassRow item={it} data={data} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted py-2">No classes today.</p>
          )}
          {others.length > 0 && (
            <>
              <h3 className="small mt-4 mb-1.5 font-bold uppercase tracking-wide text-[var(--muted)]">Also today</h3>
              <DayList items={others} />
            </>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-[var(--space)]">
          {alerts.length > 0 && (
            <section aria-labelledby="att-h" className="min-w-0">
              <h2 id="att-h" className="h2 mb-2">
                Attendance
              </h2>
              <ul className="flex flex-col gap-2">
                {alerts.map(({ course, stats }) => (
                  <li key={course.id} className="card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 p-3">
                    <span aria-hidden="true" className="h-8 w-1.5 shrink-0 rounded" style={{ background: courseColor(course, data) }} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {course.code}: {stats.status === 'below' ? 'below the minimum' : 'close to the minimum'}
                      </span>
                      <span className="small muted block">
                        {Math.round(stats.pct ?? 0)}% attended · minimum {course.attendanceMin}% ·{' '}
                        {stats.absencesLeft < 0 ? `${-stats.absencesLeft} absence${stats.absencesLeft === -1 ? '' : 's'} over the limit` : `you can miss ${stats.absencesLeft} more`}
                      </span>
                    </span>
                    <AttendanceMeter pct={stats.pct} min={course.attendanceMin} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="due-h" className="min-w-0">
            <h2 id="due-h" className="h2 mb-2">
              Due soon
            </h2>
            {due.length ? (
              <ul className="flex min-w-0 flex-col gap-2">
                {due.map((it) => (
                  <li key={it.id} className="min-w-0">
                    <p className="small mb-0.5 font-semibold text-[var(--muted)]">
                      {formatDate(it.date, { weekday: true })} · {daysAway(today, it.date)}
                    </p>
                    <ItemRow item={it} data={data} onOpen={actions.open} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted py-2">Nothing due in the next 14 days.</p>
            )}
          </section>
          {overdue.length > 0 && (
            <section aria-labelledby="od-h" className="min-w-0">
              <h2 id="od-h" className="h2 mb-2">
                Overdue tasks
              </h2>
              <DayList items={overdue} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function NextClassCard({ next, now, data }: { next: NonNullable<ReturnType<typeof nextClass>>; now: HM; data: AppData }) {
  const actions = useActions();
  const o = next.occurrence;
  const course = data.courseById.get(o.courseId);
  if (!course) return null;
  const place = classPlace(o);
  const when = next.inProgress
    ? `Now, until ${formatTime(o.end)}`
    : o.date === data.today
      ? `Starts ${countdown(now, o.start)}`
      : `${formatDate(o.date, { weekday: true })} · ${daysAway(data.today, o.date)}`;
  const item = toItem(o, course.code, course.title);
  return (
    <section aria-labelledby="next-h" className="card flex min-w-0 overflow-hidden">
      <span aria-hidden="true" className="w-2 shrink-0" style={{ background: courseColor(course, data) }} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        <h2 id="next-h" className="small font-bold uppercase tracking-wide text-[var(--muted)]">
          {next.inProgress ? 'Class now' : 'Next class'}
        </h2>
        <p className="h2 wrap-safe">
          {course.code} <span className="font-normal">{course.title}</span>
        </p>
        <p className="font-semibold text-[var(--accent)]">
          {when}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <span>
            <Icon icon={Clock} size={16} className="mr-1 inline align-[-3px]" />
            {formatTime(o.start)}–{formatTime(o.end)}
          </span>
          {place && (
            <span>
              <Icon icon={MapPin} size={16} className="mr-1 inline align-[-3px]" />
              {place === 'Online' ? 'Online (makeup day)' : `Room ${place}`}
            </span>
          )}
        </p>
        <button type="button" className="btn mt-1 self-start" onClick={() => actions.open(item)}>
          Class details
        </button>
      </div>
    </section>
  );
}

function toItem(o: NonNullable<ReturnType<typeof nextClass>>['occurrence'], code: string, title: string): AgendaItem {
  return { id: `class:${o.key}:${o.start}`, kind: 'class', date: o.date, start: o.start, end: o.end, title: `${code} ${title}`, typeId: 'class', courseId: o.courseId, room: o.room, refId: o.key, occurrence: o };
}

/** A class of today with one-tap attendance next to it. */
function ClassRow({ item, data }: { item: AgendaItem; data: AppData }) {
  const actions = useActions();
  const o = item.occurrence!;
  const status = data.logs.get(o.key)?.status;
  const name = styleOf(item, data).title;
  const mark = (s: 'present' | 'absent') => void setAttendance(data.db, o.courseId, o.date, status === s ? undefined : s);
  return (
    <div className="flex min-w-0 items-stretch gap-2">
      <div className="min-w-0 flex-1">
        <ItemRow item={item} data={data} onOpen={actions.open} />
      </div>
      <div role="group" aria-label={`Attendance for ${name}`} className="flex shrink-0 gap-1">
        <button
          type="button"
          aria-pressed={status === 'present'}
          aria-label="Present"
          title="Present"
          onClick={() => mark('present')}
          className={`btn min-w-[var(--tap)] px-2 ${status === 'present' ? 'btn-primary' : ''}`}
        >
          <Icon icon={Check} />
        </button>
        <button
          type="button"
          aria-pressed={status === 'absent'}
          aria-label="Absent"
          title="Absent"
          onClick={() => mark('absent')}
          className={`btn min-w-[var(--tap)] px-2 ${status === 'absent' ? 'border-[var(--danger)] bg-[var(--danger)] text-white' : ''}`}
        >
          <Icon icon={X} />
        </button>
      </div>
    </div>
  );
}
