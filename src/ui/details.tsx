import { Check, CircleCheck, CircleX, ExternalLink, Minus, Plus, TriangleAlert, Undo2, X } from 'lucide-react';
import { useToggleDone } from './rewards';
import { Icon } from './icons';
import { useState } from 'react';
import { applyTaskEdit, newId, nowIso, postponeAssessment, saveAssessment, saveCourse, moveClassLog, setAttendance, setClassNote } from '../db/repo';
import type { AgendaItem } from '../engine/agenda';
import { attendanceStats } from '../engine/attendance';
import { formatDate, formatRange, formatTime, isISODate, WEEKDAY_SHORT, nowHMInDhaka } from '../engine/dates';
import { deleteClass, editClass, editEvent, type EditScope } from '../engine/edits';
import { ASSESSMENT_TYPES, assessmentLabel } from '../engine/eventTypes';
import { movedFromLabel } from '../engine/carryOver';
import { editTask, isDoneOn, repeatLabel } from '../engine/taskRepeat';
import type { Course } from '../engine/types';
import { safeUrl } from '../lib/safeUrl';
import { useActions } from './actions';
import { Field, EVENT_NOUN, ScopeDialog, TASK_NOUN, useToast } from './components';
import { useData, type AppData } from './data';
import { courseHref } from './hooks';
import { Glyph } from './glyph';
import { courseColor, styleOf, tileStyle } from './items';
import { TemplateActions } from './templates';

export function ItemDetail({ item }: { item: AgendaItem }) {
  const data = useData();
  const s = styleOf(item, data);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-2xl" style={tileStyle(s)}>
          <Glyph icon={s.icon} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="small muted">
            {s.typeLabel} · {formatDate(item.date, { weekday: true, year: true })}
          </p>
          <p className="h2 wrap-safe">{s.title}</p>
          <p className="small muted wrap-safe">{s.subtitle}</p>
        </div>
      </div>
      {item.kind === 'class' && <ClassDetail item={item} data={data} />}
      {item.kind === 'assessment' && <AssessmentDetail id={item.refId} data={data} />}
      {item.kind === 'event' && <EventDetail id={item.refId} date={item.date} data={data} />}
      {item.kind === 'task' && <TaskDetail id={item.refId} date={item.date} data={data} />}
      {item.kind === 'official' && <OfficialDetail item={item} data={data} />}
    </div>
  );
}

function ClassDetail({ item, data }: { item: AgendaItem; data: AppData }) {
  const actions = useActions();
  const toast = useToast();
  const occ = item.occurrence!;
  const course = data.courseById.get(occ.courseId);
  const log = data.logs.get(occ.key);
  const [note, setNote] = useState(log?.note ?? '');
  const [scopeFor, setScopeFor] = useState<null | 'cancel' | 'change'>(null);
  const [change, setChange] = useState({ date: occ.date, start: occ.start, end: occ.end, room: occ.room ?? '' });
  const [editing, setEditing] = useState(false);
  if (!course) return null;

  const mark = async (status: 'present' | 'absent') => {
    await setAttendance(data.db, course.id, occ.date, log?.status === status ? undefined : status, occ.key);
  };
  const quickAdd = async (type: (typeof ASSESSMENT_TYPES)['theory'][number]) => {
    const now = nowIso();
    const id = newId();
    await saveAssessment(data.db, { id, courseId: course.id, type, date: occ.date, history: [], createdAt: now, updatedAt: now });
    const label = assessmentLabel(type, course.kind, data.types);
    toast(`Added ${label} for ${course.code} on ${formatDate(occ.date)}`, {
      label: 'Edit',
      run: async () => {
        const a = await data.db.assessments.get(id);
        if (a) actions.show({ kind: 'assessment', assessment: a });
      },
    });
  };
  const apply = async (scope: EditScope) => {
    const ctx = { classesStart: data.calendar.classesStart, newId };
    const next =
      scopeFor === 'cancel'
        ? deleteClass(course, occ, scope, ctx)
        : editClass(course, occ, { toDate: scope === 'one' ? change.date : undefined, start: change.start, end: change.end, room: change.room }, scope, ctx);
    await saveCourse(data.db, next);
    // Moving one class to another day takes its attendance mark and note with it.
    if (scopeFor !== 'cancel' && scope === 'one' && change.date && change.date !== occ.date) await moveClassLog(data.db, occ.key, course.id, change.date);
    setScopeFor(null);
    setEditing(false);
    toast(scopeFor === 'cancel' ? 'Class cancelled' : 'Class updated');
    actions.close();
  };
  const stats = attendanceStats(
    data.schedule.occurrences.filter((o) => o.courseId === course.id),
    data.logs,
    data.today,
    course.attendanceMin,
    nowHMInDhaka(),
  );

  return (
    <>
      <fieldset className="min-w-0">
        <legend className="label">Attendance</legend>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={log?.status === 'present'} onClick={() => mark('present')} className={`btn ${log?.status === 'present' ? 'btn-primary' : ''}`}>
            <Icon icon={Check} /> Present
          </button>
          <button
            type="button"
            aria-pressed={log?.status === 'absent'}
            onClick={() => mark('absent')}
            className={`btn ${log?.status === 'absent' ? 'border-[var(--danger)] bg-[var(--danger)] text-white' : ''}`}
          >
            <Icon icon={X} /> Absent
          </button>
        </div>
        <p className="small muted mt-1">
          {course.code}: {stats.pct === null ? 'no ticks yet' : `${Math.round(stats.pct)}% attended`} · minimum {course.attendanceMin}%
        </p>
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="label">Add for this class</legend>
        <div className="flex flex-wrap gap-1.5">
          {ASSESSMENT_TYPES[course.kind].map((t) => {
            const st = data.typeById.get(t);
            return (
              <button key={t} type="button" className="btn" onClick={() => void quickAdd(t)}>
                <Glyph icon={st?.icon} /> {assessmentLabel(t, course.kind, data.types)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <Field label="Class note">
        {(id) => (
          <textarea
            id={id}
            className="input min-h-20"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== (log?.note ?? '') && void setClassNote(data.db, course.id, occ.date, note.trim(), occ.key)}
            placeholder="What was covered, homework…"
          />
        )}
      </Field>
      {course.link && (
        <a className="btn self-start" href={safeUrl(course.link)} target="_blank" rel="noopener noreferrer">
          Open course link <Icon icon={ExternalLink} size={16} />
        </a>
      )}
      {editing ? (
        <div className="card flex flex-col gap-3 p-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date (this class only)">{(id) => <input id={id} type="date" className="input" value={change.date} onChange={(e) => setChange({ ...change, date: e.target.value })} />}</Field>
            <Field label="Room">{(id) => <input id={id} className="input" value={change.room} onChange={(e) => setChange({ ...change, room: e.target.value })} />}</Field>
            <Field label="Starts">{(id) => <input id={id} type="time" className="input" value={change.start} onChange={(e) => setChange({ ...change, start: e.target.value })} />}</Field>
            <Field label="Ends">{(id) => <input id={id} type="time" className="input" value={change.end} onChange={(e) => setChange({ ...change, end: e.target.value })} />}</Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!isISODate(change.date) || change.start >= change.end}
              onClick={() => (occ.extraId || change.date !== occ.date ? void apply('one') : setScopeFor('change'))}
            >
              Save change
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)}>
              Back
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            Change or move
          </button>
          <button type="button" className="btn btn-danger" onClick={() => (occ.extraId ? void apply('one') : setScopeFor('cancel'))}>
            Cancel class
          </button>
        </div>
      )}
      {scopeFor && <ScopeDialog action={scopeFor === 'cancel' ? 'Cancel class' : 'Change class'} onClose={() => setScopeFor(null)} onPick={(s) => void apply(s)} />}
    </>
  );
}

function AssessmentDetail({ id, data }: { id: string; data: AppData }) {
  const actions = useActions();
  const toast = useToast();
  const toggleDone = useToggleDone();
  const a = data.assessments.find((x) => x.id === id);
  const [to, setTo] = useState('');
  if (!a) return <p className="muted">This item was deleted.</p>;
  const conflicts = data.conflicts.filter((c) => c.assessmentIds.includes(a.id));
  return (
    <>
      {conflicts.map((c) => (
        <p key={c.id} role="alert" className="rounded-lg bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">
          <Icon icon={TriangleAlert} className="mr-1 inline align-[-3px]" /> {c.message}
        </p>
      ))}
      {a.notes && <p className="wrap-safe whitespace-pre-wrap">{a.notes}</p>}
      {a.history.length > 0 && (
        <div>
          <p className="label">Postponed</p>
          <ul className="small list-inside list-disc">
            {a.history.map((h, i) => (
              <li key={i}>
                from {formatDate(h.from, { weekday: true })}
                {h.fromStart ? ` ${formatTime(h.fromStart)}` : ''} to {formatDate(h.to, { weekday: true })}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field label="Postpone to">{(fid) => <input id={fid} type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
        <button
          type="button"
          className="btn"
          disabled={!isISODate(to) || to === a.date}
          onClick={async () => {
            await postponeAssessment(data.db, a.id, to, a.start, a.end);
            toast(`Postponed to ${formatDate(to, { weekday: true })}`);
            setTo('');
          }}
        >
          Postpone
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => void toggleDone({ assessment: a })} aria-pressed={!!a.done}>
          <Icon icon={a.done ? Undo2 : Check} /> {a.done ? 'Mark not done' : 'Mark done'}
        </button>
        <button type="button" className="btn" onClick={() => actions.show({ kind: 'assessment', assessment: a })}>
          Edit
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={async () => {
            await data.db.assessments.delete(a.id);
            actions.close();
            toast('Deleted', { label: 'Undo', run: () => void data.db.assessments.put({ ...a, updatedAt: nowIso() }) });
          }}
        >
          Delete
        </button>
      </div>
    </>
  );
}

function EventDetail({ id, date, data }: { id: string; date: string; data: AppData }) {
  const actions = useActions();
  const toast = useToast();
  const [askScope, setAskScope] = useState(false);
  const ev = data.events.find((e) => e.id === id);
  if (!ev) return <p className="muted">This item was deleted.</p>;
  const del = async (scope: EditScope) => {
    const r = editEvent(ev, date, 'delete', scope, nowIso(), newId);
    await data.db.events.bulkPut(r.put);
    await data.db.events.bulkDelete(r.remove);
    setAskScope(false);
    actions.close();
    toast('Event deleted');
  };
  const link = safeUrl(ev.link);
  return (
    <>
      {ev.repeat && (
        <p className="small muted">
          Repeats every {ev.repeat.days.map((d) => WEEKDAY_SHORT[d]).join(', ')} until {formatDate(ev.repeat.until)}
        </p>
      )}
      {ev.notes && <p className="wrap-safe whitespace-pre-wrap">{ev.notes}</p>}
      {link && (
        <a className="btn self-start" href={link} target="_blank" rel="noopener noreferrer">
          Open link <Icon icon={ExternalLink} size={16} />
        </a>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => actions.show({ kind: 'event', event: ev, occurrenceDate: date })}>
          Edit
        </button>
        <button type="button" className="btn btn-danger" onClick={() => (ev.repeat ? setAskScope(true) : void del('all'))}>
          Delete
        </button>
      </div>
      {askScope && <ScopeDialog action="Delete event" noun={EVENT_NOUN} onClose={() => setAskScope(false)} onPick={(s) => void del(s)} />}
    </>
  );
}

function TaskDetail({ id, date, data }: { id: string; date: string; data: AppData }) {
  const actions = useActions();
  const toast = useToast();
  const toggleDone = useToggleDone();
  const [askScope, setAskScope] = useState(false);
  const t = data.tasks.find((x) => x.id === id);
  if (!t) return <p className="muted">This item was deleted.</p>;
  // For a repeating task, everything here is about the day that was opened.
  const done = isDoneOn(t, date, data.taskLogs);
  const del = async (scope: EditScope) => {
    const removed = await applyTaskEdit(data.db, editTask(t, date, 'delete', scope, nowIso(), newId));
    setAskScope(false);
    actions.close();
    const undo = async () => {
      await data.db.tasks.put({ ...t, updatedAt: nowIso() });
      await data.db.taskLogs.bulkPut(removed);
    };
    toast('Task deleted', { label: 'Undo', run: () => void undo() });
  };
  return (
    <>
      <button type="button" className={`btn self-start ${done ? '' : 'btn-primary'}`} aria-pressed={done} onClick={() => void toggleDone({ task: t, date })}>
        <Icon icon={done ? Undo2 : Check} /> {done ? 'Mark not done' : t.repeat ? 'Mark done for this day' : 'Mark done'}
      </button>
      {t.repeat && <p className="small muted">{repeatLabel(t.repeat)}</p>}
      <p className="small muted">Priority: {t.priority}</p>
      {!t.repeat && !t.done && !!t.moves?.length && (
        <p className="small muted">
          Moved from {movedFromLabel(t.moves.at(-1)!.from, data.today)}
          {t.moves.length > 1 && `, first due ${formatDate(t.moves[0]!.from, { weekday: true })}`}
        </p>
      )}
      {t.subtasks.length > 0 && (
        <ul className="flex flex-col gap-1">
          {t.subtasks.map((s) => (
            <li key={s.id}>
              <label className="flex min-h-[var(--tap)] items-center gap-2">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={s.done}
                  onChange={() => void data.db.tasks.put({ ...t, subtasks: t.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)), updatedAt: nowIso() })}
                />
                <span className={`wrap-safe strike ${s.done ? 'done opacity-60' : ''}`}>{s.title}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {t.notes && <p className="wrap-safe whitespace-pre-wrap">{t.notes}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => actions.show({ kind: 'task', task: t, occurrenceDate: t.repeat ? date : undefined })}>
          Edit
        </button>
        <button type="button" className="btn btn-danger" onClick={() => (t.repeat ? setAskScope(true) : void del('all'))}>
          Delete
        </button>
      </div>
      {askScope && <ScopeDialog action="Delete task" noun={TASK_NOUN} onClose={() => setAskScope(false)} onPick={(s) => void del(s)} />}
    </>
  );
}

function OfficialDetail({ item, data }: { item: AgendaItem; data: AppData }) {
  const rule = data.calendar.rules.find((r) => r.id === item.refId);
  const ev = data.calendar.events.find((e) => e.id === item.refId);
  const note = rule?.note ?? ev?.note;
  const removed = data.schedule.removed.filter((r) => r.ruleId === item.refId);
  return (
    <>
      {rule && rule.type !== 'MAKEUP_DAY' && rule.type !== 'MOVE_COURSE' && <p>{formatRange(rule.start, rule.end)}</p>}
      {note && <p className="wrap-safe">{note}</p>}
      {item.tentative && <p className="small muted">Tentative: depends on the moon.</p>}
      {removed.length > 0 && (
        <p className="small muted">
          {removed.length} of your classes {removed.length === 1 ? 'is' : 'are'} off because of this.
        </p>
      )}
      <p className="small muted">From the official academic calendar (unofficial copy). Check with your department.</p>
    </>
  );
}

// ---------- Course card (Courses view) ----------

/** A course card; `labs` are linked labs shown inside it (the theory + lab group). */
export function CourseCard({ course, labs = [], nested = false }: { course: Course; labs?: readonly Course[]; nested?: boolean }) {
  const data = useData();
  const actions = useActions();
  const occ = data.schedule.occurrences.filter((o) => o.courseId === course.id);
  const stats = attendanceStats(occ, data.logs, data.today, course.attendanceMin, nowHMInDhaka());
  const color = courseColor(course, data);
  const linked = course.linkedCourseId ? data.courseById.get(course.linkedCourseId) : undefined;
  const statusText = { none: 'No attendance marked yet', ok: 'On track', close: 'Getting close to the minimum', below: 'Below the minimum' }[stats.status];
  const statusIcon = { none: Minus, ok: CircleCheck, close: TriangleAlert, below: CircleX }[stats.status];
  const Heading = nested ? 'h4' : 'h3';
  return (
    <article className={`flex min-w-0 overflow-hidden ${nested ? 'rounded-lg border border-[var(--border)]' : 'card'}`}>
      <span aria-hidden="true" className="w-2 shrink-0" style={{ background: color }} />
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <Heading className="h2 min-w-0">
            {/* The code and title open the course page; a tall link, so it's easy to tap. */}
            <a href={courseHref(course.id)} className="group flex min-h-[var(--tap)] min-w-0 flex-col justify-center underline-offset-4">
              <span className="truncate-safe group-hover:underline">{course.code}</span>
              <span className="wrap-safe text-base font-normal group-hover:underline">{course.title}</span>
            </a>
          </Heading>
          <span className="small muted">
            {course.kind === 'lab' ? 'Lab' : 'Theory'}
            {course.section && ` · Sec ${course.section}`}
          </span>
        </div>
        {(course.teacher || linked) && (
          <p className="small muted wrap-safe">
            {course.teacher}
            {course.teacher && linked && !nested && ' · '}
            {linked && !nested && `Linked to ${linked.code}`}
          </p>
        )}
        {course.sessions.length === 0 &&
          (course.noFixedSlot ? (
            <p className="small muted">No fixed time slot</p>
          ) : (
            <p className="small rounded bg-[var(--warn-bg)] px-2 py-1 text-[var(--warn-text)]">
              <Icon icon={TriangleAlert} size={16} className="mr-1 inline align-[-3px]" /> No class times yet. Edit to add them.
            </p>
          ))}
        <ul className="small muted">
          {course.sessions.map((s) => (
            <li key={s.id}>
              {s.days.map((d) => WEEKDAY_SHORT[d]).join(' + ')} · {formatTime(s.start)}–{formatTime(s.end)}
              {s.room && ` · ${s.room}`}
              {s.from && ` · from ${formatDate(s.from)}`}
              {s.until && ` · until ${formatDate(s.until)}`}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <AttendanceMeter pct={stats.pct} min={course.attendanceMin} />
          <span className="small">
            <Icon icon={statusIcon} size={16} className="mr-1 inline align-[-3px]" />
            {statusText}
          </span>
        </div>
        <p className="small muted">
          Present {stats.present} · Absent {stats.absent} · Not marked {stats.unmarked} · {occ.length} classes this trimester
          {stats.pct !== null && ` · You can miss ${Math.max(stats.absencesLeft, 0)} more`}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => actions.show({ kind: 'course', course })}>
            Edit
          </button>
          <button type="button" className="btn" onClick={() => actions.show({ kind: 'assessment', preset: { courseId: course.id } })}>
            <Icon icon={Plus} /> Assessment
          </button>
        </div>
        <TemplateActions course={course} />
        {labs.map((lab) => (
          <CourseCard key={lab.id} course={lab} nested />
        ))}
      </div>
    </article>
  );
}

export function AttendanceMeter({ pct, min }: { pct: number | null; min: number }) {
  const v = pct ?? 0;
  const below = pct !== null && pct < min;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span
        role="meter"
        aria-label="Attendance"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v)}
        aria-valuetext={pct === null ? 'No attendance marked yet' : `${Math.round(v)}%, minimum ${min}%`}
        className="relative h-2.5 min-w-16 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]"
      >
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${v}%`, background: below ? 'var(--danger)' : 'var(--accent)' }} />
        <span className="absolute inset-y-0 w-0.5 bg-[var(--text)]" style={{ left: `${min}%` }} />
      </span>
      <span className="small shrink-0 font-semibold tabular-nums">{pct === null ? '—' : `${Math.round(v)}%`}</span>
    </span>
  );
}
