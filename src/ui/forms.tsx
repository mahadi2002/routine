import { Glyph } from './glyph';
import { Plus, Search, TriangleAlert, X } from 'lucide-react';
import { Icon } from './icons';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useProgrammeCourses } from './catalogHooks';
import { applyTaskEdit, assignColor, newId, nowIso, ownersOf, saveAssessment, saveCourse } from '../db/repo';
import { curriculumCourses, findCatalogCourse, type CatalogCourse } from '../engine/catalog';
import { nextFreeColor, type ColorOwner } from '../engine/colors';
import { formatDate, formatTime, isHM, isISODate, WEEK, WEEKDAY_SHORT, hmToMinutes, weekdayOf } from '../engine/dates';
import { editEvent, type EditScope } from '../engine/edits';
import { ASSESSMENT_TYPES, assessmentLabel } from '../engine/eventTypes';
import { suggestTheoryLink } from '../engine/linking';
import { DAY_PAIRS, LAB_SLOTS, sameDays, sameSlot, THEORY_SLOTS } from '../engine/slots';
import { timingError, timingOfTask } from '../engine/taskTiming';
import { editTask, repeatChoice, repeatDays, repeatError, taskLogKey, type RepeatChoice, type TaskPatch } from '../engine/taskRepeat';
import { calendarEnd, classTimeOn, nextClass } from '../engine/schedule';
import { classClashes, detectConflicts } from '../engine/conflicts';
import type { Assessment, Course, CourseKind, CustomEvent, EventTypeId, Priority, Session, Task, TaskTiming, Weekday } from '../engine/types';
import { safeUrl } from '../lib/safeUrl';
import { ColorPicker, Dialog, Field, EVENT_NOUN, ScopeDialog, TASK_NOUN, useToast } from './components';
import { useData } from './data';
import { useCarryOver } from './carryOver';
import { courseColor } from './items';
import { TemplateSuggestion } from './templates';

export function DayPicker({ days, onChange, legend = 'Days' }: { days: Weekday[]; onChange: (d: Weekday[]) => void; legend?: string }) {
  return (
    <fieldset className="min-w-0">
      <legend className="label">{legend}</legend>
      <div className="grid grid-cols-7 gap-1">
        {WEEK.map((d) => {
          const on = days.includes(d);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? days.filter((x) => x !== d) : WEEK.filter((w) => w === d || days.includes(w)))}
              className={`btn min-w-0 px-0 ${on ? 'btn-primary' : ''}`}
            >
              {WEEKDAY_SHORT[d]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** One-tap choices for UIU's usual class days and times; the day buttons and time fields stay for anything else. */
function SlotChips({ session, kind, onChange }: { session: Session; kind: CourseKind; onChange: (p: Partial<Session>) => void }) {
  const slots = kind === 'lab' ? LAB_SLOTS : THEORY_SLOTS;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {kind === 'theory' && (
        <div role="group" aria-label="Usual day pairs" className="flex flex-wrap gap-1.5">
          {DAY_PAIRS.map((pair) => {
            const on = sameDays(session.days, pair);
            return (
              <button key={pair.join()} type="button" aria-pressed={on} className={`chip ${on ? 'is-on' : ''}`} onClick={() => onChange({ days: [...pair] })}>
                {WEEKDAY_SHORT[pair[0]]} + {WEEKDAY_SHORT[pair[1]]}
              </button>
            );
          })}
        </div>
      )}
      <div role="group" aria-label={kind === 'lab' ? 'Usual lab times' : 'Usual class times'} className={`grid gap-1.5 ${kind === 'lab' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {slots.map((slot) => {
          const on = sameSlot(session, slot);
          return (
            <button key={slot.start} type="button" aria-pressed={on} className={`chip num w-full ${on ? 'is-on' : ''}`} onClick={() => onChange({ start: slot.start, end: slot.end })}>
              {formatTime(slot.start)} – {formatTime(slot.end)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Finds a course in the student's curriculum by code or title. */
function CurriculumSearch({ catalog, onPick }: { catalog: readonly CatalogCourse[]; onPick: (c: CatalogCourse) => void }) {
  const [q, setQ] = useState('');
  const [filled, setFilled] = useState('');
  const id = useId();
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length
    ? catalog.filter((c) => {
        const hay = `${c.code} ${c.code.replace(/\s+/g, '')} ${c.title}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
    : [];
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="label">
        Find in your curriculum
      </label>
      <div className="relative">
        <Icon icon={Search} size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--muted)]" />
        <input
          id={id}
          className="input pl-10"
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setFilled('');
          }}
          placeholder="Code or title, e.g. data structure"
          autoComplete="off"
          aria-describedby={`${id}-count`}
        />
      </div>
      <p id={`${id}-count`} role="status" className="sr-only">
        {words.length ? `${hits.length} course${hits.length === 1 ? '' : 's'} found` : filled}
      </p>
      {hits.length > 0 && (
        <ul className="flex flex-col">
          {hits.slice(0, 6).map((c) => (
            <li key={c.code}>
              <button
                type="button"
                className="item-row relative flex min-h-[var(--tap)] w-full min-w-0 items-baseline gap-3 px-2 py-2 text-left"
                onClick={() => {
                  setQ('');
                  setFilled(`Filled ${c.code}, ${c.title}`);
                  onPick(c);
                }}
              >
                <span className="num w-[5.5rem] shrink-0 font-semibold">{c.code}</span>
                <span className="wrap-safe min-w-0 flex-1">{c.title}</span>
                <span className="small muted shrink-0">
                  {c.kind === 'lab' ? 'Lab' : 'Theory'}
                  {c.credits ? ` · ${c.credits} cr` : ''}
                </span>
              </button>
            </li>
          ))}
          {hits.length > 6 && <li className="small muted px-2 py-1">{hits.length - 6} more. Keep typing to narrow it down.</li>}
        </ul>
      )}
      {words.length > 0 && !hits.length && <p className="small muted">Not in your curriculum. You can still type the code and title below.</p>}
    </div>
  );
}

function timeError(start?: string, end?: string): string | null {
  if (!start && !end) return null;
  if (!isHM(start) || !isHM(end)) return 'Enter both a start and an end time.';
  if (hmToMinutes(start) >= hmToMinutes(end)) return 'End time must be after start time.';
  return null;
}

// ---------- Course ----------

/** The course list of the student's curriculum, loaded in the background; empty until then or without a profile. */
function useCatalogCourses(programmeId: string | undefined, curriculumId: string | undefined): CatalogCourse[] {
  const file = useProgrammeCourses(programmeId);
  return useMemo(() => curriculumCourses(file, curriculumId), [file, curriculumId]);
}

/** A new course filled in from the curriculum (the term's suggested courses). */
export interface CoursePreset {
  code: string;
  title: string;
  kind: CourseKind;
}

export function CourseForm({ course, preset, onClose }: { course?: Course; preset?: CoursePreset; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  // A new course's id is fixed when the form opens, so saving twice updates the same course.
  const [newCourseId] = useState(newId);
  const saving = useRef(false);
  const owners = ownersOf(data.courses, data.types, data.categories);
  const [code, setCode] = useState(course?.code ?? preset?.code ?? '');
  const [title, setTitle] = useState(course?.title ?? preset?.title ?? '');
  const [section, setSection] = useState(course?.section ?? '');
  const [teacher, setTeacher] = useState(course?.teacher ?? '');
  const [kind, setKind] = useState<CourseKind>(course?.kind ?? preset?.kind ?? 'theory');
  const [linked, setLinked] = useState(course?.linkedCourseId ?? '');
  const [link, setLink] = useState(course?.link ?? '');
  const [minPct, setMinPct] = useState(course?.attendanceMin ?? 80);
  const [color, setColor] = useState(course?.color ?? nextFreeColor(owners));
  const [swapWith, setSwapWith] = useState<ColorOwner | undefined>();
  const [sessions, setSessions] = useState<Session[]>(
    course?.sessions.length ? course.sessions : [{ id: newId(), days: [], start: '08:30', end: '09:50', room: '' }],
  );
  const [noSlot, setNoSlot] = useState(course?.noFixedSlot ?? false);
  const [templateId, setTemplateId] = useState(course?.templateId);
  const [error, setError] = useState<string | null>(null);

  const catalog = useCatalogCourses(data.profile?.departmentId, data.profile?.curriculumId);
  const sectionRef = useRef<HTMLInputElement>(null);
  // The course list loads in the background: a code typed before it arrived is filled in once it does.
  useEffect(() => {
    const hit = !course && !title.trim() ? findCatalogCourse(catalog, code) : undefined;
    if (!hit) return;
    setCode(hit.code);
    setTitle(hit.title);
    setKind(hit.kind);
  }, [catalog]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the list arrives
  const suggestion = kind === 'lab' && !linked ? suggestTheoryLink({ code, title, kind }, data.courses.filter((c) => c.id !== course?.id)) : undefined;
  const theories = data.courses.filter((c) => c.kind === 'theory' && c.id !== course?.id);
  const patchSession = (i: number, p: Partial<Session>) => setSessions((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  // Other courses this one would meet at the same time, before saving.
  const draftId = course?.id ?? newCourseId;
  const clashes = noSlot
    ? []
    : classClashes([...data.courses.filter((c) => c.id !== draftId), { id: draftId, code: code.trim().toUpperCase() || 'This course', sessions } as Course]).filter((c) => c.courseIds.includes(draftId));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim() || !title.trim()) return setError('Course code and title are required.');
    for (const s of noSlot ? [] : sessions) {
      if (!s.days.length) return setError('Pick at least one day for every class time, or tick "No fixed time slot".');
      const t = timeError(s.start, s.end);
      if (t) return setError(t);
    }
    if (link.trim() && !safeUrl(link)) return setError('The link must start with http:// or https://');
    if (!(minPct >= 0 && minPct <= 100)) return setError('Minimum attendance must be 0–100%.');
    const key = (c: { code: string; section?: string }) => `${c.code.trim().replace(/\s+/g, ' ').toUpperCase()}|${(c.section ?? '').trim().toUpperCase()}`;
    const twin = data.courses.find((c) => c.id !== course?.id && key(c) === key({ code, section }));
    if (twin) return setError(`You already have ${twin.code}${twin.section ? ` · Sec ${twin.section}` : ''}. Edit that course instead.`);
    // Saved once per click burst: a double click (or Enter twice) must not add a second copy.
    if (saving.current) return;
    saving.current = true;
    setTimeout(() => (saving.current = false), 1000);
    const now = nowIso();
    const keepColor = swapWith ? (course?.color ?? nextFreeColor(owners)) : color;
    const next: Course = {
      id: course?.id ?? newCourseId,
      trimesterId: course?.trimesterId ?? data.calendar.trimesterId,
      code: code.trim().replace(/\s+/g, ' ').toUpperCase(),
      title: title.trim(),
      section: section.trim().toUpperCase(),
      teacher: teacher.trim(),
      kind,
      linkedCourseId: kind === 'lab' && linked ? linked : undefined,
      color: keepColor,
      attendanceMin: minPct,
      sessions: noSlot ? [] : sessions.map((s) => ({ ...s, room: s.room?.trim() || undefined })),
      noFixedSlot: noSlot || undefined,
      exceptions: course?.exceptions ?? [],
      link: safeUrl(link),
      hidden: course?.hidden,
      templateId,
      createdAt: course?.createdAt ?? now,
      updatedAt: now,
    };
    await saveCourse(data.db, next);
    if (swapWith) await assignColor(data.db, { kind: 'course', id: next.id }, color, true);
    toast(course ? `Saved ${next.code}` : `Added ${next.code}`);
    onClose();
  }

  return (
    <Dialog guard
      title={course ? `Edit ${course.code}` : 'Add course'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="course-form" className="btn btn-primary">
            Save course
          </button>
        </>
      }
    >
      <form id="course-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <fieldset className="min-w-0">
          <legend className="label">Type</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['theory', 'lab'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} className={`btn ${kind === k ? 'btn-primary' : ''}`} onClick={() => setKind(k)}>
                {k === 'theory' ? 'Theory' : 'Lab'}
              </button>
            ))}
          </div>
        </fieldset>
        {!course && catalog.length > 0 && (
          <CurriculumSearch
            catalog={catalog}
            onPick={(c) => {
              setCode(c.code);
              setTitle(c.title);
              setKind(c.kind);
              sectionRef.current?.focus();
            }}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
          <Field label="Course code">
            {(id) => (
              <>
                <input
                  id={id}
                  className="input"
                  maxLength={20}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    // Picking a course from the department's list fills in its title and type.
                    const hit = !course ? findCatalogCourse(catalog, e.target.value) : undefined;
                    if (hit) {
                      setCode(hit.code);
                      if (!title.trim()) setTitle(hit.title);
                      setKind(hit.kind);
                    }
                  }}
                  placeholder="e.g. CSE 1111"
                  autoComplete="off"
                  required
                />
              </>
            )}
          </Field>
          <Field label="Section">
            {(id) => <input id={id} ref={sectionRef} className="input" value={section} onChange={(e) => setSection(e.target.value)} placeholder="e.g. A" autoComplete="off" />}
          </Field>
        </div>
        {!course && (
          <TemplateSuggestion
            trimesterId={data.calendar.trimesterId}
            code={code}
            section={section}
            onAdopt={(t) => {
              setTitle(t.title);
              setKind(t.kind);
              setTeacher(t.teacher ?? '');
              setSessions(t.sessions.map((s) => ({ id: newId(), days: s.days, start: s.start, end: s.end, room: s.room ?? '' })));
              setTemplateId(t.id);
            }}
          />
        )}
        <Field label="Title">
          {(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Structured Programming Language" maxLength={150} required />}
        </Field>
        <Field label="Teacher">
          {(id) => <input id={id} className="input" value={teacher} onChange={(e) => setTeacher(e.target.value)} maxLength={80} autoComplete="off" />}
        </Field>

        {kind === 'lab' && (
          <div className="flex flex-col gap-2">
            {suggestion && (
              <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius)] bg-[var(--accent-soft)] p-2">
                <span className="min-w-0 flex-1">Link to {suggestion.code}?</span>
                <button type="button" className="btn btn-primary" onClick={() => setLinked(suggestion.id)}>
                  Link
                </button>
              </div>
            )}
            <Field label="Theory course" hint="A linked lab uses a lighter shade of the theory course's colour.">
              {(id) => (
                <select id={id} className="input" value={linked} onChange={(e) => setLinked(e.target.value)}>
                  <option value="">Not linked</option>
                  {theories.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} · {t.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}

        <label className="flex min-h-[var(--tap)] items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={noSlot} onChange={(e) => setNoSlot(e.target.checked)} /> No fixed time slot (FYDP, thesis…)
        </label>
        {!noSlot && sessions.map((s, i) => (
          <fieldset key={s.id} className="card flex min-w-0 flex-col gap-3 p-3">
            <legend className="label px-1">Class time {sessions.length > 1 ? i + 1 : ''}</legend>
            <SlotChips session={s} kind={kind} onChange={(p) => patchSession(i, p)} />
            <DayPicker days={s.days} onChange={(d) => patchSession(i, { days: d })} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Starts">{(id) => <input id={id} type="time" className="input" value={s.start} onChange={(e) => patchSession(i, { start: e.target.value })} />}</Field>
              <Field label="Ends">{(id) => <input id={id} type="time" className="input" value={s.end} onChange={(e) => patchSession(i, { end: e.target.value })} />}</Field>
              <div className="col-span-2 sm:col-span-1">
                <Field label="Room">{(id) => <input id={id} className="input" value={s.room ?? ''} onChange={(e) => patchSession(i, { room: e.target.value })} maxLength={60} />}</Field>
              </div>
            </div>
            {sessions.length > 1 && (
              <button type="button" className="btn btn-danger self-start" onClick={() => setSessions((all) => all.filter((_, j) => j !== i))}>
                Remove this class time
              </button>
            )}
          </fieldset>
        ))}
        {!noSlot && (
          <button
            type="button"
            className="btn self-start"
            onClick={() => setSessions((s) => [...s, { id: newId(), days: [], start: s.at(-1)?.start ?? '08:30', end: s.at(-1)?.end ?? '09:50', room: '' }])}
          >
            <Icon icon={Plus} /> Another class time
          </button>
        )}

        {kind === 'lab' && linked ? (
          <p className="small muted">Colour: lighter shade of the linked theory course.</p>
        ) : (
          <ColorPicker
            value={color}
            owners={owners}
            selfId={course?.id}
            onPick={(c, owner) => {
              setColor(c);
              setSwapWith(owner);
            }}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Minimum attendance %">
            {(id) => <input id={id} type="number" inputMode="numeric" min={0} max={100} className="input" value={minPct} onChange={(e) => setMinPct(Number(e.target.value))} />}
          </Field>
          <Field label="Link (optional)" hint="Classroom or course page, http(s) only.">
            {(id) => <input id={id} type="url" className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />}
          </Field>
        </div>
        {clashes.map((w) => (
          <p key={w.id} role="status" className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">
            <Icon icon={TriangleAlert} className="mr-1 inline align-[-3px]" /> {w.message} You can still save it.
          </p>
        ))}
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

// ---------- Assessment (also the quick add) ----------

export interface AssessmentPreset {
  courseId?: string;
  type?: EventTypeId;
  date?: string;
}

export function AssessmentForm({ assessment, preset, onClose }: { assessment?: Assessment; preset?: AssessmentPreset; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const [newAssessmentId] = useState(newId);
  const saving = useRef(false);
  const firstCourse = assessment?.courseId ?? preset?.courseId ?? data.courses[0]?.id ?? '';
  const [courseId, setCourseId] = useState(firstCourse);
  const course = data.courseById.get(courseId);
  const typesFor = ASSESSMENT_TYPES[course?.kind ?? 'theory'];
  const defaultDate = (cid: string) => nextClass(data.schedule.occurrences, cid, data.today)?.date ?? data.today;
  const [type, setType] = useState<EventTypeId>(assessment?.type ?? preset?.type ?? typesFor[0]!);
  const [date, setDate] = useState(assessment?.date ?? preset?.date ?? defaultDate(firstCourse));
  const [dateTouched, setDateTouched] = useState(!!(assessment || preset?.date));
  const [more, setMore] = useState(!!assessment);
  const [startInput, setStart] = useState(assessment?.start ?? '');
  const [endInput, setEnd] = useState(assessment?.end ?? '');
  // A new assessment takes the course's class time on the chosen date, until the times are edited.
  const [timeTouched, setTimeTouched] = useState(!!assessment);
  const classTime = classTimeOn(data.schedule.occurrences, courseId, date);
  const start = timeTouched ? startInput : (classTime?.start ?? '');
  const end = timeTouched ? endInput : (classTime?.end ?? '');
  const [title, setTitle] = useState(assessment?.title ?? '');
  const [notes, setNotes] = useState(assessment?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  if (!data.courses.length) {
    return (
      <Dialog title="Add assessment" onClose={onClose}>
        <p>Add a course first. Assessments belong to a course.</p>
      </Dialog>
    );
  }

  function pickCourse(id: string) {
    setCourseId(id);
    const k = data.courseById.get(id)?.kind ?? 'theory';
    if (!ASSESSMENT_TYPES[k].includes(type)) setType(ASSESSMENT_TYPES[k][0]!);
    if (!dateTouched) setDate(defaultDate(id));
  }

  // Conflicts this assessment would cause (holiday, outside the exam window, another exam that day), before saving.
  const draftId = assessment?.id ?? 'draft';
  const warnings =
    course && isISODate(date)
      ? detectConflicts(
          data.calendar,
          data.courses,
          [...data.assessments.filter((a) => a.id !== draftId), { id: draftId, courseId, type, date, start: start || undefined, end: end || undefined, history: [], createdAt: '', updatedAt: '' }],
          data.types,
        ).filter((c) => c.assessmentIds.includes(draftId))
      : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!course) return setError('Pick a course.');
    if (!isISODate(date)) return setError('Pick a date.');
    const t = timeError(start || undefined, end || undefined);
    if (t && !(start && !end)) return setError(t);
    // Saved once per click burst: a double click (or Enter twice) must not add a second copy.
    if (saving.current) return;
    saving.current = true;
    setTimeout(() => (saving.current = false), 1000);
    const now = nowIso();
    const history = [...(assessment?.history ?? [])];
    if (assessment && assessment.date !== date) history.push({ from: assessment.date, fromStart: assessment.start, to: date, at: now });
    const next: Assessment = {
      id: assessment?.id ?? newAssessmentId,
      courseId,
      type,
      title: title.trim() || undefined,
      date,
      start: start || undefined,
      end: end || undefined,
      notes: notes.trim() || undefined,
      done: assessment?.done,
      history,
      createdAt: assessment?.createdAt ?? now,
      updatedAt: now,
    };
    await saveAssessment(data.db, next);
    const label = assessmentLabel(type, course.kind, data.types);
    toast(`${assessment ? 'Saved' : 'Added'} ${label} for ${course.code} on ${formatDate(date, { weekday: true })}`);
    onClose();
  }

  return (
    <Dialog guard
      title={assessment ? 'Edit assessment' : 'Add assessment'}
      onClose={onClose}
      footer={
        <>
          {!more && (
            <button type="button" className="btn btn-ghost mr-auto" onClick={() => setMore(true)}>
              More options
            </button>
          )}
          <button type="submit" form="assessment-form" className="btn btn-primary">
            Save
          </button>
        </>
      }
    >
      <form id="assessment-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <fieldset className="min-w-0">
          <legend className="label">Course</legend>
          <div className="flex flex-wrap gap-1.5">
            {data.courses.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === courseId}
                onClick={() => pickCourse(c.id)}
                className={`btn max-w-full ${c.id === courseId ? 'btn-primary' : ''}`}
              >
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: courseColor(c, data) }} />
                <span className="truncate-safe">{c.code}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="label">Type</legend>
          <div className="flex flex-wrap gap-1.5">
            {typesFor.map((t) => {
              const s = data.typeById.get(t);
              return (
                <button key={t} type="button" aria-pressed={t === type} onClick={() => setType(t)} className={`btn ${t === type ? 'btn-primary' : ''}`}>
                  <Glyph icon={s?.icon} /> {assessmentLabel(t, course?.kind ?? 'theory', data.types)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Field label="Date" hint={!dateTouched ? 'Defaults to the next class of this course.' : undefined}>
          {(id) => (
            <input
              id={id}
              type="date"
              className="input"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setDateTouched(true);
              }}
            />
          )}
        </Field>
        {!more && !timeTouched && (
          <p className="small muted">
            {classTime ? `At the class time, ${formatTime(classTime.start)}–${formatTime(classTime.end)}.` : 'No class that day, so no time is set.'} Change it under More options.
          </p>
        )}
        {more && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts (optional)">
                {(id) => (
                  <input
                    id={id}
                    type="time"
                    className="input"
                    value={start}
                    onChange={(e) => {
                      if (!timeTouched) setEnd(end);
                      setTimeTouched(true);
                      setStart(e.target.value);
                    }}
                  />
                )}
              </Field>
              <Field label="Ends (optional)">
                {(id) => (
                  <input
                    id={id}
                    type="time"
                    className="input"
                    value={end}
                    onChange={(e) => {
                      if (!timeTouched) setStart(start);
                      setTimeTouched(true);
                      setEnd(e.target.value);
                    }}
                  />
                )}
              </Field>
            </div>
            <Field label="Title (optional)">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Chapters 1–3" maxLength={150} />}</Field>
            <Field label="Notes">{(id) => <textarea id={id} className="input min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field>
          </>
        )}
        {warnings.map((w) => (
          <p key={w.id} role="status" className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">
            <Icon icon={TriangleAlert} className="mr-1 inline align-[-3px]" /> {w.message} You can still save it.
          </p>
        ))}
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

// ---------- Custom event ----------

export function EventForm({ event, occurrenceDate, preset, onClose }: { event?: CustomEvent; occurrenceDate?: string; preset?: { date?: string; courseId?: string }; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const [newEventId] = useState(newId);
  const saving = useRef(false);
  const [title, setTitle] = useState(event?.title ?? '');
  const [date, setDate] = useState(occurrenceDate ?? event?.date ?? preset?.date ?? data.today);
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [start, setStart] = useState(event?.start ?? '17:00');
  const [end, setEnd] = useState(event?.end ?? '18:00');
  const [courseId, setCourseId] = useState(event?.courseId ?? preset?.courseId ?? '');
  const [categoryId, setCategoryId] = useState(event?.categoryId ?? '');
  const [repeats, setRepeats] = useState(!!event?.repeat);
  const [days, setDays] = useState<Weekday[]>(event?.repeat?.days ?? []);
  const [until, setUntil] = useState(event?.repeat?.until ?? data.calendar.classesEnd);
  const [location, setLocation] = useState(event?.location ?? '');
  const [link, setLink] = useState(event?.link ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [askScope, setAskScope] = useState(false);

  function build() {
    return {
      title: title.trim(),
      allDay,
      start: allDay ? undefined : start,
      end: allDay ? undefined : end,
      courseId: courseId || undefined,
      categoryId: categoryId || undefined,
      location: location.trim() || undefined,
      link: safeUrl(link),
      notes: notes.trim() || undefined,
      date,
      repeat: repeats ? { days, until } : undefined,
    };
  }

  function problem(): string | null {
    if (!title.trim()) return 'Give the event a title.';
    if (!isISODate(date)) return 'Pick a date.';
    if (!allDay && timeError(start, end)) return timeError(start, end);
    if (repeats && (!days.length || !isISODate(until) || until < date)) return 'Pick repeat days and an end date after the start.';
    if (link.trim() && !safeUrl(link)) return 'The link must start with http:// or https://';
    return null;
  }

  function validate(): boolean {
    const p = problem();
    setError(p);
    return !p;
  }

  async function save(scope: EditScope) {
    // Saved once per click burst: a double click (or Enter twice) must not add a second copy.
    if (saving.current) return;
    saving.current = true;
    setTimeout(() => (saving.current = false), 1000);
    const now = nowIso();
    if (!event) {
      await data.db.events.put({ ...build(), id: newEventId, createdAt: now, updatedAt: now });
    } else {
      const r = editEvent(event, occurrenceDate ?? event.date, build(), scope, now, newId);
      await data.db.transaction('rw', data.db.events, async () => {
        await data.db.events.bulkPut(r.put);
        await data.db.events.bulkDelete(r.remove);
      });
    }
    toast(event ? 'Event saved' : 'Event added');
    onClose();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    if (event?.repeat) setAskScope(true);
    else void save('all');
  }

  return (
    <>
      <Dialog guard
        title={event ? 'Edit event' : 'Add event'}
        onClose={onClose}
        footer={
          <button type="submit" form="event-form" className="btn btn-primary">
            Save
          </button>
        }
      >
        <form id="event-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="Title">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Robotics club meeting" maxLength={150} />}</Field>
          <Field label="Date">{(id) => <input id={id} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          <label className="flex min-h-[var(--tap)] items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
          </label>
          {!allDay && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts">{(id) => <input id={id} type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
              <Field label="Ends">{(id) => <input id={id} type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category">
              {(id) => (
                <select id={id} className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">None</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Course (optional)">
              {(id) => (
                <select id={id} className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                  <option value="">None</option>
                  {data.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <label className="flex min-h-[var(--tap)] items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} /> Repeats weekly
          </label>
          {repeats && (
            <>
              <DayPicker days={days} onChange={setDays} legend="Repeat on" />
              <Field label="Until">{(id) => <input id={id} type="date" className="input" value={until} onChange={(e) => setUntil(e.target.value)} />}</Field>
            </>
          )}
          <Field label="Place">{(id) => <input id={id} className="input" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={100} />}</Field>
          <Field label="Link (optional)">{(id) => <input id={id} type="url" className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />}</Field>
          <Field label="Notes">{(id) => <textarea id={id} className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field>
          {error && (
            <p role="alert" className="font-semibold text-[var(--danger)]">
              {error}
            </p>
          )}
        </form>
      </Dialog>
      {askScope && <ScopeDialog action="Change event" noun={EVENT_NOUN} onClose={() => setAskScope(false)} onPick={(s) => void save(s)} />}
    </>
  );
}

// ---------- Task ----------

export function TaskForm({
  task,
  occurrenceDate,
  preset,
  onClose,
}: {
  task?: Task;
  /** The day of a repeating task that was opened; saving asks whether the change is for that day, it and later days, or all. */
  occurrenceDate?: string;
  preset?: { due?: string; courseId?: string };
  onClose: () => void;
}) {
  const data = useData();
  const toast = useToast();
  const [newTaskId] = useState(newId);
  const saving = useRef(false);
  const [title, setTitle] = useState(task?.title ?? '');
  const [due, setDue] = useState(occurrenceDate ?? task?.due ?? preset?.due ?? '');
  const [dueTime, setDueTime] = useState(task?.dueTime ?? '');
  const initial = timingOfTask(task ?? {});
  const [mode, setMode] = useState<TaskTiming['mode']>(initial.mode);
  const [periodStart, setPeriodStart] = useState(initial.mode === 'period' ? initial.start : '16:00');
  const [periodEnd, setPeriodEnd] = useState(initial.mode === 'period' ? initial.end : '18:00');
  const [spanFrom, setSpanFrom] = useState(initial.mode === 'span' ? initial.from : '');
  const [repeat, setRepeat] = useState<RepeatChoice>(repeatChoice(task?.repeat));
  const [repeatOn, setRepeatOn] = useState<Weekday[]>(task?.repeat?.days ?? []);
  // A repeat runs to the end of the trimester unless the student says otherwise.
  const trimesterEnd = calendarEnd(data.calendar);
  const [until, setUntil] = useState(task?.repeat?.until ?? trimesterEnd);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [categoryId, setCategoryId] = useState(task?.categoryId ?? '');
  const [courseId, setCourseId] = useState(task?.courseId ?? preset?.courseId ?? '');
  const [subtasks, setSubtasks] = useState(task?.subtasks ?? []);
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [carry, setCarry] = useState<'' | 'yes' | 'no'>(task?.carryOver === undefined ? '' : task.carryOver ? 'yes' : 'no');
  const carryDefault = useCarryOver().on;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<TaskPatch | null>(null);
  const [askDelete, setAskDelete] = useState(false);
  // A from – to task already covers many days, so only deadlines and time periods repeat.
  const repeats = mode !== 'span' && repeat !== 'none';

  function pickRepeat(choice: RepeatChoice) {
    setRepeat(choice);
    // "Every week" starts on the first day's weekday; the student can add more.
    if (choice === 'weekly' && !repeatOn.length && isISODate(due)) setRepeatOn([weekdayOf(due)]);
  }

  async function save(patch: TaskPatch, scope: EditScope) {
    // Saved once per click burst: a double click (or Enter twice) must not add a second copy.
    if (saving.current) return;
    saving.current = true;
    setTimeout(() => (saving.current = false), 1000);
    const now = nowIso();
    if (task) {
      const date = occurrenceDate ?? task.due ?? '';
      await applyTaskEdit(data.db, editTask(task, date, patch, scope, now, newId, data.taskLogs.get(taskLogKey(task.id, date))));
    } else {
      await data.db.tasks.put({ ...patch, id: newTaskId, title: title.trim(), done: false, priority, subtasks: patch.subtasks ?? [], createdAt: now, updatedAt: now });
    }
    toast(task ? 'Task saved' : 'Task added');
    onClose();
  }

  // Here as well as in the details panel: a task with no date is never on Today or the calendar, so this is the only place to delete it.
  async function remove(t: Task, scope: EditScope) {
    const removed = await applyTaskEdit(data.db, editTask(t, occurrenceDate ?? t.due ?? '', 'delete', scope, nowIso(), newId));
    setAskDelete(false);
    onClose();
    const undo = async () => {
      await data.db.tasks.put({ ...t, updatedAt: nowIso() });
      await data.db.taskLogs.bulkPut(removed);
    };
    toast('Task deleted', { label: 'Undo', run: () => void undo() });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError('Give the task a title.');
    if (due && !isISODate(due)) return setError('Pick a valid due date.');
    const timing: TaskTiming =
      mode === 'period' ? { mode, start: periodStart, end: periodEnd } : mode === 'span' ? { mode, from: spanFrom } : { mode: 'deadline' };
    if (mode === 'span' && !isISODate(spanFrom)) return setError('Pick the first day.');
    const wrong = timingError(due || undefined, timing);
    if (wrong) return setError(wrong);
    const rule = repeats ? { days: repeatDays(repeat, repeatOn), until } : undefined;
    const badRepeat = repeatError(due || undefined, timing, rule);
    if (badRepeat) return setError(badRepeat);
    setError(null);
    const patch: TaskPatch = {
      title: title.trim(),
      due: due || undefined,
      dueTime: mode === 'deadline' && due && dueTime ? dueTime : undefined,
      timing: mode === 'deadline' ? undefined : timing,
      repeat: rule,
      priority,
      subtasks: subtasks.filter((s) => s.title.trim()),
      categoryId: categoryId || undefined,
      courseId: courseId || undefined,
      notes: notes.trim() || undefined,
      carryOver: repeats || !carry ? undefined : carry === 'yes',
      // A new date set by hand starts the history afresh; repeating tasks never carry over.
      moves: task?.moves && !repeats && task.due === (due || undefined) ? task.moves : undefined,
    };
    if (task?.repeat) setPending(patch);
    else void save(patch, 'all');
  }

  return (
    <>
    <Dialog guard
      title={task ? 'Edit task' : 'Add task'}
      onClose={onClose}
      footer={
        <>
          {task && (
            <button type="button" className="btn btn-danger" onClick={() => (task.repeat ? setAskDelete(true) : void remove(task, 'all'))}>
              Delete
            </button>
          )}
          <button type="submit" form="task-form" className="btn btn-primary">
            Save
          </button>
        </>
      }
    >
      <form id="task-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Task">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Grade lab reports" maxLength={200} />}</Field>
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="label">When</legend>
          <div role="group" aria-label="How it's timed" className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['deadline', 'Deadline'],
                ['period', 'Time period'],
                ['span', 'From – to'],
              ] as const
            ).map(([m, label]) => (
              <button key={m} type="button" aria-pressed={mode === m} className={`chip w-full ${mode === m ? 'is-on' : ''}`} onClick={() => setMode(m)}>
                {label}
              </button>
            ))}
          </div>
          {mode === 'deadline' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={repeats ? 'First day' : 'Due date'}>{(id) => <input id={id} type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
              <Field label="By (optional)">{(id) => <input id={id} type="time" className="input" value={dueTime} disabled={!due} onChange={(e) => setDueTime(e.target.value)} />}</Field>
            </div>
          )}
          {mode === 'period' && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-1">
                <Field label={repeats ? 'First day' : 'Day'}>{(id) => <input id={id} type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
              </div>
              <Field label="From">{(id) => <input id={id} type="time" className="input" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />}</Field>
              <Field label="To">{(id) => <input id={id} type="time" className="input" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />}</Field>
            </div>
          )}
          {mode === 'span' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="First day">{(id) => <input id={id} type="date" className="input" value={spanFrom} onChange={(e) => setSpanFrom(e.target.value)} />}</Field>
              <Field label="Last day">{(id) => <input id={id} type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
            </div>
          )}
          {mode !== 'span' && (
            <Field label="Repeats">
              {(id) => (
                <select id={id} className="input" value={repeat} onChange={(e) => pickRepeat(e.target.value as RepeatChoice)}>
                  <option value="none">Doesn’t repeat</option>
                  <option value="daily">Every day</option>
                  <option value="weekly">Every week, on chosen days</option>
                  <option value="weekdays">Every weekday (Sun–Thu)</option>
                </select>
              )}
            </Field>
          )}
          {repeats && repeat === 'weekly' && <DayPicker days={repeatOn} onChange={setRepeatOn} legend="Repeat on" />}
          {repeats && (
            <Field label="Until" hint={until === trimesterEnd ? 'The end of the trimester.' : undefined}>
              {(id) => <input id={id} type="date" className="input" value={until} onChange={(e) => setUntil(e.target.value)} />}
            </Field>
          )}
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="label">Priority</legend>
          <div className="grid grid-cols-3 gap-2">
            {(['low', 'medium', 'high'] as const).map((p) => (
              <button key={p} type="button" aria-pressed={p === priority} className={`btn ${p === priority ? 'btn-primary' : ''}`} onClick={() => setPriority(p)}>
                {p === 'high' ? 'High' : p === 'medium' ? 'Medium' : 'Low'}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            {(id) => (
              <select id={id} className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">None</option>
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Course (optional)">
            {(id) => (
              <select id={id} className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                <option value="">None</option>
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="label">Subtasks</legend>
          {subtasks.map((s, i) => (
            <div key={s.id} className="flex gap-2">
              <input
                aria-label={`Subtask ${i + 1}`}
                className="input"
                value={s.title}
                onChange={(e) => setSubtasks((all) => all.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))}
              />
              <button type="button" className="btn" aria-label={`Remove subtask ${i + 1}`} onClick={() => setSubtasks((all) => all.filter((x) => x.id !== s.id))}>
                <Icon icon={X} />
              </button>
            </div>
          ))}
          <button type="button" className="btn self-start" onClick={() => setSubtasks((all) => [...all, { id: newId(), title: '', done: false }])}>
            <Icon icon={Plus} /> Subtask
          </button>
        </fieldset>
        {!repeats && (
          <Field label="If it's not done by then">
            {(id) => (
              <select id={id} className="input" value={carry} onChange={(e) => setCarry(e.target.value as typeof carry)}>
                <option value="">{carryDefault ? 'Move it to the next day (your setting)' : 'Show it in Missed (your setting)'}</option>
                <option value="yes">Move it to the next day</option>
                <option value="no">Show it in Missed</option>
              </select>
            )}
          </Field>
        )}
        <Field label="Notes">{(id) => <textarea id={id} className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field>
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
    {pending && <ScopeDialog action="Change task" noun={TASK_NOUN} onClose={() => setPending(null)} onPick={(scope) => void save(pending, scope)} />}
    {askDelete && task && <ScopeDialog action="Delete task" noun={TASK_NOUN} onClose={() => setAskDelete(false)} onPick={(scope) => void remove(task, scope)} />}
    </>
  );
}
