import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, Check, Clock, CornerDownRight, FileUp, MapPin, Moon, Plus, TriangleAlert, UserRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CATALOG, LET_GO, setSetting } from '../../db/repo';
import { codeKey, findDepartment, termPlan, type CatalogCourse } from '../../engine/catalog';
import { addDays, diffDays, formatDate, formatTime, nowHMInDhaka } from '../../engine/dates';
import { greeting, ordinal, termWeek } from '../../engine/encourage';
import { isMissedItem } from '../../engine/taskTiming';
import { carriedNote } from '../../engine/carryOver';
import { TermCheckinCard } from '../checkin';
import { Announcements } from '../announcements';
import { WhatsNew } from '../whatsNew';
import { ExamRoutineCard } from '../examRoutine';
import { IosHomeScreenHint } from '../iosHint';
import { upcomingDeadlines, whenLeft } from '../../engine/deadlines';
import { useToggleDone } from '../rewards';
import { greetName } from '../../engine/profile';
import { OlderIntakeNote } from '../profile';
import { removalOn } from '../../engine/schedule';
import { attendanceAlerts, classPlace, countdown, daysAway, dueSoon, nextClass } from '../../engine/today';
import type { AgendaItem } from '../../engine/agenda';
import type { HM } from '../../engine/types';
import { AttendanceButtons } from '../attendance';
import { useActions } from '../actions';
import { Empty } from '../components';
import { DataSafetyNotice } from '../dataSafety';
import { useData, type AppData } from '../data';
import { AttendanceMeter } from '../details';
import { Icon } from '../icons';
import { termWord, useProgrammeCourses } from '../catalogHooks';
import { courseColor, ItemRow, styleOf } from '../items';
import { DayList, useItems, ViewHeader } from './shared';

/**
 * Everything coming up in the next two weeks, once each: the student's CTs and tasks and the official deadlines,
 * by date. Official deadlines show even when the official calendar layer is hidden.
 */
function ComingUp({ items }: { items: readonly AgendaItem[] }) {
  const data = useData();
  const actions = useActions();
  // Official dates come from the deadlines list (which leaves out teachers' dates); opening one uses its agenda item when it has one.
  const agenda = new Map(items.filter((i) => i.kind === 'official').map((i) => [`${i.title}|${i.date}`, i]));
  const deadlines = upcomingDeadlines(
    data.calendar.events.map((e) => ({ id: e.id, kind: 'official', title: e.title, date: e.start, endDate: e.end }) as AgendaItem),
    data.today,
  );
  const rows = [
    ...items.filter((i) => i.kind !== 'official').map((item) => ({ date: item.date, item: item as AgendaItem | undefined, title: item.title, id: item.id })),
    ...deadlines.map((d) => ({ date: d.date, item: agenda.get(`${d.title}|${d.date}`), title: d.title, id: d.id })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <section aria-labelledby="coming-h" className="card pad flex min-w-0 flex-col gap-2">
      <h2 id="coming-h" className="h2">
        Coming up
      </h2>
      {rows.length ? (
        <ul className="flex min-w-0 flex-col">
          {rows.map((r) => {
            const left = diffDays(r.date, data.today);
            return (
              <li key={r.id} className="flex min-w-0 items-center gap-x-2.5 border-t border-[var(--rule)] py-1 first:border-t-0 [&_.item-row]:border-t-0">
                <span className={`due-pill ${r.item?.kind === 'assessment' ? 'is-exam' : left <= 2 ? 'is-soon' : ''}`}>{whenLeft(left)}</span>
                {r.item ? (
                  <span className="min-w-0 flex-1">
                    <ItemRow item={r.item} data={data} onOpen={actions.open} />
                  </span>
                ) : (
                  <span className="min-w-0 flex-1 py-2">
                    <span className="block wrap-safe">{r.title}</span>
                    <span className="small muted block">{formatDate(r.date, { weekday: true })}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted py-2">Nothing due in the next 14 days.</p>
      )}
      <a href="#/settings" className="small inline-flex min-h-[var(--tap)] items-center self-start text-[var(--accent)] underline">
        Reminders for deadlines in your calendar app
      </a>
    </section>
  );
}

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
  // Tasks and hand-ins whose time has passed without a tick, newest first; ones the student let go stay gone.
  const letGo = useLiveQuery(async () => new Set(((await data.db.settings.get(LET_GO))?.value as string[] | undefined) ?? []), [data.db]) ?? new Set<string>();
  const missed = [...pastItems, ...todays].filter((i) => isMissedItem(i, today, now) && !letGo.has(i.id)).sort((a, b) => b.date.localeCompare(a.date));
  const hidden = new Set(data.layers.hiddenCourseIds);
  const next = nextClass(
    data.schedule.occurrences.filter((o) => !hidden.has(o.courseId)),
    today,
    now,
  );
  const carried = carriedNote(data.tasks, today);
  const classes = todays.filter((i) => i.kind === 'class');
  const others = todays.filter((i) => i.kind !== 'class' && i.kind !== 'official');
  const due = dueSoon(soonItems, today);
  // With no class to come, the first deadline moves up to "Next up" instead of showing twice.
  const dueList = next ? due : due.slice(1);
  const alerts = attendanceAlerts(data.courses, data.schedule.occurrences, data.logs, today);
  const off = removalOn(data.calendar, today);
  const conflicts = [...data.clashes, ...data.conflicts.filter((c) => c.date >= today)];
  const week = termWeek(data.calendar, today);
  const name = data.profile ? greetName(data.profile) : '';
  const plan = useTermPlan();
  const when =
    week
      ? `Week ${week.week} of ${week.of} · ${data.trimesterName}`
      : today < data.calendar.classesStart
        ? `${data.trimesterName} classes start ${formatDate(data.calendar.classesStart, { weekday: true })}`
        : data.trimesterName;

  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader greeting={!!name} title={name ? `${greeting(now)}, ${name}` : 'Today'} sub={`${formatDate(today, { weekday: true, year: true })} · ${when}`} />
      <Announcements />
      <WhatsNew />
      <IosHomeScreenHint />
      <div className="grid min-w-0 items-start gap-[var(--space)] lg:grid-cols-2">
        {next ? <NextClassCard next={next} now={now} data={data} /> : due[0] && <NextUp item={due[0]} />}
        <ComingUp items={dueList} />
      </div>
      <TermCheckinCard />
      <ExamRoutineCard />
      {!data.courses.length && <TermPlan plan={plan} />}
      {!data.courses.length && !plan?.length && (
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
            <p key={c.id} role="alert" className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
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

      <div className={`grid min-w-0 gap-[var(--space)] ${alerts.length ? 'lg:grid-cols-2' : ''}`}>
        <div className="flex min-w-0 flex-col gap-[var(--space)]">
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
                <h3 className="mt-4 mb-1.5 font-semibold text-[var(--muted)]">Also today</h3>
                {carried && (
                  <p className="small muted mb-1.5">
                    <Icon icon={CornerDownRight} size={14} className="mr-1 inline align-[-2px]" />
                    {carried}
                  </p>
                )}
                <DayList items={others} />
              </>
            )}
          </section>
          {missed.length > 0 && (
            <section aria-labelledby="missed-h" className="min-w-0">
              <h2 id="missed-h" className="h2">
                Missed ({missed.length})
              </h2>
              <p className="small muted mb-2">These slipped past. If you did them, tick them off; if not, let them go and move on.</p>
              <ul className="flex min-w-0 flex-col">
                {missed.map((it) => (
                  <li key={it.id} className="min-w-0">
                    <MissedRow item={it} letGo={letGo} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className={alerts.length ? 'flex min-w-0 flex-col gap-[var(--space)]' : 'hidden'}>
          {alerts.length > 0 && (
            <section aria-labelledby="att-h" className="min-w-0">
              <h2 id="att-h" className="h2 mb-2">
                Attendance
              </h2>
              <ul className="flex flex-col">
                {alerts.map(({ course, stats }) => (
                  <li key={course.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <span aria-hidden="true" className="swatch-edge h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: courseColor(course, data) }} />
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
        </div>
      </div>
      {data.courses.length > 0 && <TermPlan plan={plan} hideable />}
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
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const left = next.inProgress ? Math.max(0, minutes(o.end) - minutes(now)) : null;
  const span = minutes(o.end) - minutes(o.start);
  const progress = left !== null && span > 0 ? Math.min(100, Math.max(0, ((span - left) / span) * 100)) : null;
  return (
    <section aria-labelledby="next-h" className="hero-card">
      <h2 id="next-h" className="hero-label label-mono small font-semibold uppercase">
        {next.inProgress ? 'Class now' : 'Next class'}
      </h2>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="wrap-safe">
          <span className="hero-title block">{course.code}</span>
          <span className="block">{course.title}</span>
        </p>
        {progress !== null && (
          <div className="hero-meter" aria-hidden="true">
            <i style={{ width: `${progress}%` }} />
          </div>
        )}
        <p className="font-semibold">
          {when}
          {left !== null && ` · ${left} min left`}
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
        <button type="button" className="btn btn-primary mt-1 self-start" onClick={() => actions.open(item)}>
          Class details
        </button>
      </div>
    </section>
  );
}

/**
 * The courses the student's curriculum suggests for their current trimester, until they are added.
 * Students who set up before term numbers existed are asked for theirs.
 */
function useTermPlan() {
  const data = useData();
  const p = data.profile;
  const file = useProgrammeCourses(p?.departmentId);
  if (!p?.termNumber) return undefined;
  const have = new Set(data.courses.map((c) => codeKey(c.code)));
  return termPlan(file, p.curriculumId, p.termNumber).filter((c) => !c.code || !have.has(codeKey(c.code)));
}

/** Remembered per term on this device: hiding the suggestions for one term doesn't hide the next term's. */
const planHiddenKey = (termNumber: number | undefined) => `routine-plan-hidden-${termNumber ?? 0}`;

function TermPlan({ plan, hideable = false }: { plan: ReturnType<typeof useTermPlan>; hideable?: boolean }) {
  const data = useData();
  const actions = useActions();
  const p = data.profile;
  const dept = p ? findDepartment(CATALOG, p.departmentId) : undefined;
  const [hidden, setHidden] = useState(() => {
    try {
      return hideable && localStorage.getItem(planHiddenKey(p?.termNumber)) === '1';
    } catch {
      return false;
    }
  });
  if (!p || !dept || hidden) return null;
  const word = termWord(dept);
  if (!p.termNumber) {
    return (
      <section className="card pad flex min-w-0 flex-wrap items-center gap-3" aria-labelledby="term-ask-h">
        <Icon icon={UserRound} size={22} className="text-[var(--accent)]" />
        <div className="min-w-0 flex-1 basis-60">
          <h2 id="term-ask-h" className="font-semibold">
            Which {word} are you in?
          </h2>
          <p className="small muted">Add it to your profile and রুটিন will suggest this {word}'s courses from your curriculum.</p>
        </div>
        <a href="#/settings" className="btn">
          Update profile
        </a>
      </section>
    );
  }
  if (!plan?.length) return null;
  return (
    <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="plan-h">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 id="plan-h" className="h2">
            {hideable ? `More from your ${ordinal(p.termNumber)} ${word}` : `Your ${ordinal(p.termNumber)} ${word}`}
          </h2>
          {hideable && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                try {
                  localStorage.setItem(planHiddenKey(p.termNumber), '1');
                } catch {
                  // Not remembered; hidden for now.
                }
                setHidden(true);
              }}
            >
              Hide
            </button>
          )}
        </div>
        <p className="small muted">Usually taken now, from your curriculum. Add the ones you're taking, then set their days and times.</p>
        {/* Once a course is added the student has checked their list; the note has done its job. */}
        {!data.courses.length && <OlderIntakeNote termNumber={p.termNumber} curriculumId={p.curriculumId} dept={dept} />}
      </div>
      <ul className="flex min-w-0 flex-col">
        {plan.map((c, i) => (
          <li key={`${c.code ?? c.title}-${i}`} className="flex min-w-0 items-center gap-3 border-t border-[var(--rule)] py-1.5 first:border-t-0">
            <span className="num w-[5.5rem] shrink-0 font-semibold">{c.code ?? ''}</span>
            <span className="wrap-safe min-w-0 flex-1">{c.title}</span>
            {c.code && (
              <button
                type="button"
                className="btn btn-ghost shrink-0 text-[var(--accent)]"
                onClick={() => actions.show({ kind: 'course', preset: { code: c.code!, title: c.title, kind: (c as CatalogCourse).kind ?? 'theory' } })}
                aria-label={`Add ${c.code} ${c.title}`}
              >
                <Icon icon={Plus} /> Add
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn self-start" onClick={() => actions.show({ kind: 'importSlip' })}>
        <Icon icon={FileUp} /> Import registration slip
      </button>
    </section>
  );
}

/** A missed task or hand-in, with a tick for "I did it" and a cross for "let it go". */
function MissedRow({ item, letGo }: { item: AgendaItem; letGo: ReadonlySet<string> }) {
  const data = useData();
  const actions = useActions();
  const toggleDone = useToggleDone();
  const title = styleOf(item, data).title;
  const markDone = () => {
    const task = item.kind === 'task' ? data.tasks.find((t) => t.id === item.refId) : undefined;
    const assessment = item.kind === 'assessment' ? data.assessments.find((a) => a.id === item.refId) : undefined;
    if (task) void toggleDone({ task, date: item.date });
    else if (assessment) void toggleDone({ assessment });
  };
  return (
    // Same pair of square buttons as attendance on today's classes; the rule runs under both.
    <div className="missed-row flex min-w-0 items-center gap-2 border-t border-[var(--rule)]">
      <div className="min-w-0 flex-1">
        <ItemRow item={item} data={data} onOpen={actions.open} />
      </div>
      <button type="button" className="btn min-w-[var(--tap)] px-2" aria-label={`Mark done: ${title}`} title="I did it" onClick={markDone}>
        <Icon icon={Check} size={20} />
      </button>
      <button
        type="button"
        className="btn min-w-[var(--tap)] px-2"
        aria-label={`Let it go: ${title}`}
        title="Let it go"
        onClick={() => void setSetting(data.db, LET_GO, [...letGo, item.id])}
      >
        <Icon icon={X} size={20} />
      </button>
    </div>
  );
}

/** Without a class to come, the next deadline is what's next. */
function NextUp({ item }: { item: AgendaItem }) {
  const data = useData();
  const actions = useActions();
  return (
    <section aria-labelledby="nextup-h" className="card pad flex min-w-0 flex-col gap-1">
      <div>
        <h2 id="nextup-h" className="h2">
          Next up
        </h2>
        <p className="small muted">
          <time>{formatDate(item.date, { weekday: true })}</time>, {daysAway(data.today, item.date)}
        </p>
      </div>
      <ItemRow item={item} data={data} onOpen={actions.open} wrap />
    </section>
  );
}

function toItem(o: NonNullable<ReturnType<typeof nextClass>>['occurrence'], code: string, title: string): AgendaItem {
  return { id: `class:${o.key}:${o.start}`, kind: 'class', date: o.date, start: o.start, end: o.end, title: `${code} ${title}`, typeId: 'class', courseId: o.courseId, room: o.room, refId: o.key, occurrence: o };
}

/** A class of today with one-tap attendance next to it. */
function ClassRow({ item, data }: { item: AgendaItem; data: AppData }) {
  const actions = useActions();
  return (
    <div className="flex min-w-0 items-stretch gap-2">
      <div className="min-w-0 flex-1">
        <ItemRow item={item} data={data} onOpen={actions.open} />
      </div>
      <AttendanceButtons occurrence={item.occurrence!} label={`Attendance for ${styleOf(item, data).title}`} />
    </div>
  );
}
