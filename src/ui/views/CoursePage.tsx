import { ArrowLeft, BookOpen, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { deleteCourse, setClassNote } from '../../db/repo';
import { buildAgenda, type AgendaItem } from '../../engine/agenda';
import { attendanceStats } from '../../engine/attendance';
import { formatDate, formatTime, WEEKDAY_SHORT, nowHMInDhaka } from '../../engine/dates';
import { assessmentLabel } from '../../engine/eventTypes';
import { classPlace } from '../../engine/today';
import type { Course } from '../../engine/types';
import { safeUrl } from '../../lib/safeUrl';
import { useActions } from '../actions';
import { AttendanceButtons } from '../attendance';
import { Empty, useToast } from '../components';
import { useData, type AppData } from '../data';
import { AttendanceMeter } from '../details';
import { courseHref, useCourseId } from '../hooks';
import { Icon } from '../icons';
import { courseColor, ItemRow } from '../items';
import { MarksSection } from '../marks';
import { ViewHeader } from './shared';

const STATUS_TEXT = { none: 'No attendance marked yet', ok: 'On track', close: 'Getting close to the minimum', below: 'Below the minimum' } as const;

/** `#/courses/<id>`: everything about one course. */
export function CoursePage() {
  const data = useData();
  const id = useCourseId();
  const course = id ? data.courseById.get(id) : undefined;
  if (!course) {
    return (
      <div className="flex min-w-0 flex-col gap-3">
        <BackLink />
        <h1 className="sr-only">Course not found</h1>
        <Empty icon={BookOpen} title="Course not found">
          It may have been deleted.
        </Empty>
      </div>
    );
  }
  return <CourseDetail key={course.id} course={course} data={data} />;
}

function BackLink() {
  return (
    <a href="#/courses" className="btn btn-ghost self-start">
      <Icon icon={ArrowLeft} /> All courses
    </a>
  );
}

function CourseDetail({ course, data }: { course: Course; data: AppData }) {
  const actions = useActions();
  const theory = course.linkedCourseId ? data.courseById.get(course.linkedCourseId) : undefined;
  const labs = data.courses.filter((c) => c.kind === 'lab' && c.linkedCourseId === course.id);
  const items = useMemo(
    () =>
      buildAgenda(
        { calendar: data.calendar, courses: data.courses, occurrences: data.schedule.occurrences, assessments: data.assessments, events: [], tasks: [] },
        '1900-01-01',
        '2999-12-31',
      ).filter((i) => i.courseId === course.id),
    [data, course.id],
  );
  const toast = useToast();
  const classes = items.filter((i) => i.kind === 'class');
  // The last two classes and the next three; the rest of the term is one tap away.
  const [allClasses, setAllClasses] = useState(false);
  const firstUpcoming = classes.findIndex((i) => i.date >= data.today);
  const pivot = firstUpcoming === -1 ? classes.length : firstUpcoming;
  const shownClasses = allClasses ? classes : classes.slice(Math.max(0, pivot - 2), pivot + 3);
  const assessments = items.filter((i) => i.kind === 'assessment');
  const link = safeUrl(course.link);

  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <BackLink />
      <ViewHeader title={course.code} sub={course.title}>
        <button type="button" className="btn" onClick={() => actions.show({ kind: 'course', course })}>
          <Icon icon={Pencil} /> Edit
        </button>
        <button type="button" className="btn btn-primary" onClick={() => actions.show({ kind: 'assessment', preset: { courseId: course.id } })}>
          <Icon icon={Plus} /> Assessment
        </button>
      </ViewHeader>

      <section aria-label="About this course" className="card flex min-w-0 overflow-hidden">
        <span aria-hidden="true" className="w-2 shrink-0" style={{ background: courseColor(course, data) }} />
        <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-4 gap-y-1 p-4">
          <dt className="muted">Type</dt>
          <dd>{course.kind === 'lab' ? 'Lab' : 'Theory'}</dd>
          {course.section && (
            <>
              <dt className="muted">Section</dt>
              <dd>{course.section}</dd>
            </>
          )}
          {course.teacher && (
            <>
              <dt className="muted">Teacher</dt>
              <dd className="wrap-safe">{course.teacher}</dd>
            </>
          )}
          <dt className="muted">Classes</dt>
          <dd className="min-w-0">
            {course.sessions.length === 0 ? (
              course.noFixedSlot ? (
                'No fixed time slot'
              ) : (
                'No class times yet'
              )
            ) : (
              <ul>
                {course.sessions.map((s) => (
                  <li key={s.id} className="wrap-safe">
                    {s.days.map((d) => WEEKDAY_SHORT[d]).join(' + ')} · {formatTime(s.start)}–{formatTime(s.end)}
                    {s.room && ` · Room ${s.room}`}
                  </li>
                ))}
              </ul>
            )}
          </dd>
          {theory && (
            <>
              <dt className="muted">Lab of</dt>
              <dd>
                <a className="underline" href={courseHref(theory.id)}>
                  {theory.code} {theory.title}
                </a>
              </dd>
            </>
          )}
          {link && (
            <>
              <dt className="muted">Link</dt>
              <dd className="min-w-0">
                <a className="wrap-safe underline" href={link} target="_blank" rel="noopener noreferrer">
                  {link.replace(/^https?:\/\//, '')} <Icon icon={ExternalLink} size={14} className="inline align-[-2px]" />
                </a>
              </dd>
            </>
          )}
        </dl>
      </section>

      <AttendanceSummary course={course} data={data} />

      <MarksSection course={course} />

      {labs.map((lab) => (
        <LabPanel key={lab.id} lab={lab} data={data} />
      ))}

      <section aria-labelledby="as-h" className="min-w-0">
        <h2 id="as-h" className="h2 mb-2">
          Assessments
        </h2>
        {assessments.length ? (
          <ul className="flex min-w-0 flex-col gap-2">
            {assessments.map((it) => (
              <li key={it.id} className="min-w-0">
                <AssessmentRow item={it} course={course} data={data} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted py-2">No assessments yet.</p>
        )}
      </section>

      <section aria-labelledby="log-h" className="min-w-0">
        <h2 id="log-h" className="h2 mb-1">
          Classes
        </h2>
        <p className="small muted mb-2">Mark attendance and keep a note for each class.</p>
        {classes.length ? (
          <>
            <ol className="flex min-w-0 flex-col gap-2">
              {shownClasses.map((it) => (
                <li key={it.id} className="min-w-0">
                  <ClassLogRow item={it} course={course} data={data} />
                </li>
              ))}
            </ol>
            {shownClasses.length < classes.length && (
              <button type="button" className="btn mt-2" onClick={() => setAllClasses(true)}>
                Show all {classes.length} classes
              </button>
            )}
          </>
        ) : (
          <p className="muted py-2">No classes this trimester.</p>
        )}
      </section>

      <section aria-label="Delete this course" className="border-t border-[var(--rule)] pt-[var(--space)]">
        <button
          type="button"
          className="btn btn-danger"
          onClick={async () => {
            if (!confirm(`Delete ${course.code} and its assessments and attendance?`)) return;
            await deleteCourse(data.db, course.id);
            toast(`Deleted ${course.code}`);
            location.hash = '#/courses';
          }}
        >
          <Icon icon={Trash2} /> Delete course
        </button>
      </section>
    </div>
  );
}

function AttendanceSummary({ course, data }: { course: Course; data: AppData }) {
  const stats = attendanceStats(
    data.schedule.occurrences.filter((o) => o.courseId === course.id),
    data.logs,
    data.today,
    course.attendanceMin,
    nowHMInDhaka(),
  );
  return (
    <section aria-labelledby="att-h" className="card pad flex min-w-0 flex-col gap-2">
      <h2 id="att-h" className="h2">
        Attendance
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <AttendanceMeter pct={stats.pct} min={course.attendanceMin} />
        <span className="small font-semibold">{STATUS_TEXT[stats.status]}</span>
      </div>
      <p className="small muted">
        Present {stats.present} · Absent {stats.absent} · Not marked {stats.unmarked} · {stats.total} classes · minimum {course.attendanceMin}%
        {stats.pct !== null && ` · You can miss ${Math.max(stats.absencesLeft, 0)} more`}
      </p>
    </section>
  );
}

function LabPanel({ lab, data }: { lab: Course; data: AppData }) {
  const stats = attendanceStats(
    data.schedule.occurrences.filter((o) => o.courseId === lab.id),
    data.logs,
    data.today,
    lab.attendanceMin,
    nowHMInDhaka(),
  );
  return (
    <section aria-label={`Lab: ${lab.code}`} className="card flex min-w-0 overflow-hidden">
      <span aria-hidden="true" className="w-2 shrink-0" style={{ background: courseColor(lab, data) }} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        <p className="font-semibold text-[var(--muted)]">Lab</p>
        <p className="font-semibold wrap-safe">
          {lab.code} {lab.title}
          {lab.section && <span className="muted font-normal"> · Sec {lab.section}</span>}
        </p>
        <ul className="small muted">
          {lab.sessions.map((s) => (
            <li key={s.id}>
              {s.days.map((d) => WEEKDAY_SHORT[d]).join(' + ')} · {formatTime(s.start)}–{formatTime(s.end)}
              {s.room && ` · Room ${s.room}`}
            </li>
          ))}
        </ul>
        <AttendanceMeter pct={stats.pct} min={lab.attendanceMin} />
        <a className="btn mt-1 self-start" href={courseHref(lab.id)}>
          Open {lab.code}
        </a>
      </div>
    </section>
  );
}

function AssessmentRow({ item, course, data }: { item: AgendaItem; course: Course; data: AppData }) {
  const actions = useActions();
  const a = data.assessments.find((x) => x.id === item.refId);
  if (!a) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-stretch gap-2">
      <div className="min-w-0 flex-[1_1_14rem]">
        <ItemRow item={item} data={data} onOpen={actions.open} />
      </div>
      <div className="flex shrink-0 gap-1">
        <button type="button" className="btn" onClick={() => actions.show({ kind: 'assessment', assessment: a })} aria-label={`Edit ${assessmentLabel(a.type, course.kind, data.types)}, ${formatDate(a.date)}`}>
          Edit
        </button>
        <button type="button" className="btn" onClick={() => actions.open(item)} aria-label={`Postpone ${assessmentLabel(a.type, course.kind, data.types)}, ${formatDate(a.date)}`}>
          Postpone
        </button>
      </div>
    </div>
  );
}

function ClassLogRow({ item, course, data }: { item: AgendaItem; course: Course; data: AppData }) {
  const o = item.occurrence!;
  const log = data.logs.get(o.key);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(log?.note ?? '');
  const held = o.date <= data.today;
  const place = classPlace(o);
  const when = `${formatDate(o.date, { weekday: true })}, ${formatTime(o.start)}`;
  return (
    <div className={`card flex min-w-0 flex-col gap-2 p-3 ${o.date === data.today ? 'ring-2 ring-[var(--accent)]' : ''}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-[1_1_10rem]">
          <span className="block font-semibold">
            #{o.classNo} · {when}
            {o.date === data.today && ' · Today'}
          </span>
          <span className="small muted block">
            {[place && (place === 'Online' ? 'Online (makeup day)' : `Room ${place}`), o.isMakeup && o.makeupFor ? `${WEEKDAY_SHORT[o.makeupFor]} schedule` : undefined]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {held ? (
          <AttendanceButtons occurrence={o} label={`Attendance for class ${o.classNo}, ${when}`} />
        ) : (
          <span className="small muted">Upcoming</span>
        )}
        <button type="button" className="btn" aria-expanded={editing} onClick={() => setEditing(!editing)} aria-label={`${log?.note ? 'Edit note' : 'Add note'} for class ${o.classNo}`}>
          <Icon icon={Pencil} size={16} /> {log?.note ? 'Edit note' : 'Note'}
        </button>
      </div>
      {log?.note && !editing && <p className="small wrap-safe whitespace-pre-wrap">{log.note}</p>}
      {editing && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void setClassNote(data.db, course.id, o.date, note.trim(), o.key);
            setEditing(false);
          }}
        >
          <label className="sr-only" htmlFor={`note-${o.key}`}>
            Note for class {o.classNo}
          </label>
          <textarea id={`note-${o.key}`} className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was covered, homework…" />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary">
              Save note
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setNote(log?.note ?? '');
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
