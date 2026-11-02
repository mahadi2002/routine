import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useId, useState } from 'react';
import { saveCourse } from '../db/repo';
import { attendanceStats } from '../engine/attendance';
import { GRADES, type Letter } from '../engine/grades';
import { marksStanding, normalizeMarks, type CourseMarks, type MarkPart, type MarksStanding, type PartKind, type PartResult, type Score } from '../engine/marks';
import { POLICY_SOURCE, publishedScheme } from '../engine/markSchemes';
import type { Course } from '../engine/types';
import { Toggle } from './components';
import { useData, type AppData } from './data';
import { Icon } from './icons';

const newId = () => Math.random().toString(36).slice(2, 10);
const fmt = (n: number) => String(Math.round(n * 10) / 10);

/** The parts a UIU course outline usually lists; any of them can be renamed, and "Something else" adds anything. */
const PRESETS: { label: string; kind: PartKind; final?: boolean; item: string }[] = [
  { label: 'Class tests', kind: 'best', item: 'CT' },
  { label: 'Assignments', kind: 'best', item: 'Assignment' },
  { label: 'Presentations', kind: 'best', item: 'Presentation' },
  { label: 'Project updates', kind: 'best', item: 'Update' },
  { label: 'Assessments', kind: 'best', item: 'Assessment' },
  { label: 'Class performance', kind: 'best', item: 'Class' },
  { label: 'Mid-term', kind: 'exam', item: 'Mid-term' },
  { label: 'Final exam', kind: 'exam', final: true, item: 'Final' },
  { label: 'Attendance', kind: 'attendance', item: '' },
  { label: 'Something else', kind: 'best', item: 'Item' },
];
const itemName = (p: MarkPart) => PRESETS.find((x) => x.label === p.label)?.item || p.label;

/** Attendance marked in রুটিন for a course, as a percentage; undefined before any class is marked. */
export function attendancePercent(course: Course, data: AppData): number | undefined {
  const occ = data.schedule.occurrences.filter((o) => o.courseId === course.id);
  return attendanceStats(occ, data.logs, data.today, course.attendanceMin).pct ?? undefined;
}

export function useCourseMarks(course: Course) {
  const data = useData();
  const marks = normalizeMarks(course.marks) ?? { parts: [] };
  const att = attendancePercent(course, data);
  // Each change applies to the course as stored now, so quick edits in a row never overwrite one another.
  const update = (f: (m: CourseMarks) => CourseMarks) =>
    (queue = queue.then(async () => {
      const latest = (await data.db.courses.get(course.id)) ?? course;
      await saveCourse(data.db, { ...latest, marks: f(normalizeMarks(latest.marks) ?? { parts: [] }) });
    }));
  return { marks, att, standing: marksStanding(marks, att), update };
}

type PartUpdate = (f: (p: MarkPart) => MarkPart) => void;

/** Marks changes run one after another, each on what the one before saved. */
let queue: Promise<void> = Promise.resolve();

/** A text field that keeps what's typed and saves when the student leaves it. */
function DraftInput({ value, onCommit, ...rest }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  return <input {...rest} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} />;
}

/** Course page › Marks: the student's own marking rules, their marks, and what the grade they want needs. */
export function MarksSection({ course }: { course: Course }) {
  const data = useData();
  const { marks, att, standing, update } = useCourseMarks(course);
  const save = (m: CourseMarks) => void update(() => m);
  const [editing, setEditing] = useState(false);
  const published = publishedScheme(data.profile?.departmentId, course.kind);
  const updatePart = (id: string): PartUpdate => (f) => void update((m) => ({ ...m, parts: m.parts.map((x) => (x.id === id ? f(x) : x)) }));
  const addPart = (preset: (typeof PRESETS)[number]) => {
    const part: MarkPart = {
      id: newId(),
      label: preset.label === 'Something else' ? '' : preset.label,
      weight: 0,
      kind: preset.kind,
      ...(preset.final ? { final: true } : {}),
      scores: [],
      ...(preset.kind === 'attendance' ? { attendance: { mode: 'proportional' as const, source: 'app' as const } } : {}),
    };
    void update((m) => ({ ...m, parts: [...m.parts, part] }));
    setEditing(true);
  };
  const usePublished = () =>
    save({
      ...marks,
      parts: published!.components.map((c) => ({
        id: newId(),
        label: c.label,
        weight: c.weight,
        kind: c.final || /mid/i.test(c.label) ? ('exam' as const) : /attendance/i.test(c.label) && !/assignment/i.test(c.label) ? ('attendance' as const) : ('best' as const),
        ...(c.final ? { final: true } : {}),
        scores: [],
        ...(/^class attendance$/i.test(c.label) ? { attendance: { mode: 'proportional' as const, source: 'app' as const } } : {}),
      })),
    });

  return (
    <section aria-labelledby="marks-h" className="card pad flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="marks-h" className="h2">
          Marks
        </h2>
        {marks.parts.length > 0 && (
          <button type="button" className="btn btn-ghost" aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
            <Icon icon={editing ? Check : Pencil} size={18} /> {editing ? 'Done' : 'Edit marking rules'}
          </button>
        )}
      </div>

      {marks.parts.length === 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <p className="wrap-safe">
            Set up how this course is marked, from your course outline: add each part your teacher counts, its marks, and how many of each count.
          </p>
          {published && (
            <p className="small wrap-safe">
              Your department publishes a split for {course.kind} courses.{' '}
              <button type="button" className="inline-flex min-h-[var(--tap)] items-center align-middle text-[var(--accent)] underline" onClick={usePublished}>
                Start from it
              </button>{' '}
              (<a className="text-[var(--accent)] underline" href={published.source} target="_blank" rel="noopener noreferrer">source</a>), then adjust to your outline.
            </p>
          )}
        </div>
      )}

      {marks.parts.length > 0 && (
        <ul className="flex min-w-0 flex-col">
          {marks.parts.map((p) => (
            <PartRow
              key={p.id}
              part={p}
              result={standing.parts.find((r) => r.id === p.id)!}
              att={att}
              editing={editing}
              onChange={updatePart(p.id)}
              onRemove={() => confirm(`Remove ${p.label || 'this part'} and its marks?`) && void update((m) => ({ ...m, parts: m.parts.filter((x) => x.id !== p.id) }))}
            />
          ))}
        </ul>
      )}

      {(editing || marks.parts.length === 0) && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="small font-semibold">Add a part</p>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.filter((x) => x.kind !== 'attendance' || !marks.parts.some((p) => p.kind === 'attendance')).map((x) => (
              <button key={x.label} type="button" className="chip" aria-label={`Add ${x.label}`} onClick={() => addPart(x)}>
                <Icon icon={Plus} size={14} /> {x.label}
              </button>
            ))}
          </div>
          <p className="small muted wrap-safe">
            UIU’s{' '}
            <a className="text-[var(--accent)] underline" href={POLICY_SOURCE} target="_blank" rel="noopener noreferrer">
              grading policy
            </a>{' '}
            names these parts but not their weights; each teacher sets them in the course outline.
          </p>
        </div>
      )}

      {marks.parts.length > 0 && <MarksSummary marks={marks} standing={standing} onTarget={(target) => void update((m) => ({ ...m, target }))} />}
    </section>
  );
}

function PartRow({
  part: p,
  result,
  att,
  editing,
  onChange,
  onRemove,
}: {
  part: MarkPart;
  result: PartResult;
  att?: number;
  editing: boolean;
  onChange: PartUpdate;
  onRemove: () => void;
}) {
  const id = useId();
  // Rows added but not filled in yet stay here, so an empty one never counts as a zero.
  const [drafts, setDrafts] = useState<string[]>([]);
  const setScore = (s: Score | null, sid: string) => {
    setDrafts((d) => d.filter((x) => x !== sid));
    onChange((q) => ({ ...q, scores: s ? (q.scores.some((x) => x.id === sid) ? q.scores.map((x) => (x.id === sid ? s : x)) : [...q.scores, s]) : q.scores.filter((x) => x.id !== sid) }));
  };
  // An exam is out of its marks; a group's next item copies the last one's scale, or the student enters it.
  const defaultOutOf = p.kind === 'exam' ? p.weight || 0 : (p.scores.at(-1)?.outOf ?? 0);
  const rule = p.kind === 'best' ? (p.countBest ? `best ${p.countBest} of ${Math.max(p.scores.length, p.countBest)} count` : 'all count') : p.final ? 'results after the term' : '';

  return (
    <li className="flex min-w-0 flex-col gap-2 border-t border-[var(--rule)] py-2.5">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{p.label || 'Untitled part'}</span>
        <span className="small muted num">
          {fmt(p.weight)} marks{rule && ` · ${rule}`}
        </span>
        <span className="small num ml-auto">
          {fmt(result.secured)} <span className="muted">of {fmt(p.weight)}</span>
        </span>
        {editing && (
          <button type="button" className="btn btn-ghost min-w-[var(--tap)] self-center px-2 text-[var(--danger)]" aria-label={`Remove ${p.label || 'part'}`} onClick={onRemove}>
            <Icon icon={Trash2} size={18} />
          </button>
        )}
      </div>

      {editing && (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_8rem]">
          <label className="min-w-0">
            <span className="small muted">Name</span>
            <DraftInput className="input" value={p.label} placeholder="e.g. Quizzes" onCommit={(v) => onChange((q) => ({ ...q, label: v }))} />
          </label>
          <label>
            <span className="small muted">Marks</span>
            <DraftInput className="input num" inputMode="decimal" value={p.weight ? String(p.weight) : ''} placeholder="0" onCommit={(v) => onChange((q) => ({ ...q, weight: Number(v) || 0 }))} />
          </label>
          {p.kind === 'best' && (
            <label>
              <span className="small muted">Best how many</span>
              <DraftInput
                className="input num"
                inputMode="numeric"
                value={p.countBest ? String(p.countBest) : ''}
                placeholder="All"
                onCommit={(v) => onChange((q) => ({ ...q, countBest: Number(v) > 0 ? Math.floor(Number(v)) : undefined }))}
              />
            </label>
          )}
          {p.kind === 'exam' && (
            <div className="col-span-full">
              <Toggle checked={!!p.final} onChange={(v) => onChange((q) => ({ ...q, final: v || undefined }))} label="Marked after the term (final exam)" />
            </div>
          )}
        </div>
      )}

      {p.kind === 'attendance' ? (
        <AttendanceEditor part={p} att={att} editing={editing} onChange={onChange} />
      ) : (
        <ul className="flex min-w-0 flex-col gap-1">
          {(p.kind === 'exam'
            ? [p.scores[0] ?? { id: `${p.id}-1`, got: NaN, outOf: defaultOutOf }]
            : [...p.scores, ...drafts.map((d) => ({ id: d, got: NaN, outOf: defaultOutOf }))]
          ).map((s, i) => (
            <ScoreRow
              key={s.id}
              name={p.kind === 'exam' ? itemName(p) : `${itemName(p)} ${i + 1}`}
              score={s}
              counted={p.kind === 'best' && result.counted.includes(s.id)}
              removable={p.kind === 'best'}
              onChange={(x) => (x === null && drafts.includes(s.id) ? setDrafts((d) => d.filter((y) => y !== s.id)) : setScore(x, s.id))}
              id={`${id}-${i}`}
            />
          ))}
          {p.kind === 'best' && (
            <li>
              <button type="button" className="btn btn-ghost" onClick={() => setDrafts((d) => [...d, newId()])}>
                <Icon icon={Plus} size={16} /> Add {itemName(p)} {p.scores.length + drafts.length + 1}
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function ScoreRow({ name, score, counted, removable, onChange, id }: { name: string; score: Score; counted: boolean; removable: boolean; onChange: (s: Score | null) => void; id: string }) {
  const [got, setGot] = useState(Number.isFinite(score.got) ? String(score.got) : '');
  const [outOf, setOutOf] = useState(String(score.outOf || ''));
  const o = Number(outOf) || score.outOf;
  const missingScale = got.trim() !== '' && !(o > 0);
  const commit = () => {
    const g = Number(got);
    if (got.trim() === '') return removable ? undefined : onChange(null);
    if (Number.isFinite(g) && o > 0 && g >= 0) onChange({ ...score, got: Math.min(g, o), outOf: o });
  };
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_4rem_auto_4rem_var(--tap)] items-center gap-x-1.5">
      <label htmlFor={`${id}-got`} className="min-w-0">
        <span className="truncate-safe block">{name}</span>
        {counted && <span className="small block text-[var(--accent)]">counts</span>}
      </label>
      <input id={`${id}-got`} className="input num" inputMode="decimal" placeholder="—" value={got} onChange={(e) => setGot(e.target.value)} onBlur={commit} />
      <label htmlFor={`${id}-of`} className="small muted">
        of
      </label>
      <input
        id={`${id}-of`}
        className="input num"
        inputMode="decimal"
        placeholder={score.outOf ? String(score.outOf) : '?'}
        aria-invalid={missingScale || undefined}
        aria-label={`${name} out of`}
        value={outOf}
        onChange={(e) => setOutOf(e.target.value)}
        onBlur={commit}
      />
      {removable ? (
        <button type="button" className="btn btn-ghost min-w-[var(--tap)] px-0" aria-label={`Remove ${name}`} onClick={() => onChange(null)}>
          <Icon icon={X} size={16} />
        </button>
      ) : (
        <span />
      )}
      {missingScale && <p className="small col-span-full text-[var(--danger)]">Enter what it’s out of, e.g. 10 or 20.</p>}
    </li>
  );
}

function AttendanceEditor({ part: p, att, editing, onChange }: { part: MarkPart; att?: number; editing: boolean; onChange: PartUpdate }) {
  const rule = p.attendance ?? { mode: 'proportional' as const, source: 'app' as const };
  const set = (r: Partial<typeof rule>) => onChange((q) => ({ ...q, attendance: { ...(q.attendance ?? rule), ...r } }));
  const bands = rule.bands ?? [];
  const percent = rule.source === 'manual' ? rule.manualPercent : att;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="small wrap-safe">
        {percent === undefined
          ? rule.source === 'app'
            ? 'No classes marked yet. Mark attendance on Today, or enter your percentage.'
            : 'Enter your attendance percentage.'
          : `Attendance ${fmt(percent)}%${rule.source === 'app' ? ', from the classes you marked in রুটিন' : ''}. Below 80% you can’t sit the final (UIU rule).`}
      </p>
      <div role="group" aria-label="Attendance from" className="flex flex-wrap gap-1.5">
        <button type="button" className={`chip ${rule.source === 'app' ? 'is-on' : ''}`} aria-pressed={rule.source === 'app'} onClick={() => set({ source: 'app' })}>
          From my marked classes
        </button>
        <button type="button" className={`chip ${rule.source === 'manual' ? 'is-on' : ''}`} aria-pressed={rule.source === 'manual'} onClick={() => set({ source: 'manual' })}>
          I’ll enter it
        </button>
      </div>
      {rule.source === 'manual' && (
        <label className="flex items-center gap-2">
          <span className="small">Attendance</span>
          <input
            className="input num w-24"
            inputMode="decimal"
            defaultValue={rule.manualPercent ?? ''}
            onBlur={(e) => set({ manualPercent: e.target.value.trim() === '' ? undefined : Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
          />
          <span aria-hidden="true">%</span>
        </label>
      )}
      {editing && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div role="group" aria-label="How attendance is marked" className="flex flex-wrap gap-1.5">
            <button type="button" className={`chip ${rule.mode === 'proportional' ? 'is-on' : ''}`} aria-pressed={rule.mode === 'proportional'} onClick={() => set({ mode: 'proportional' })}>
              In proportion
            </button>
            <button type="button" className={`chip ${rule.mode === 'bands' ? 'is-on' : ''}`} aria-pressed={rule.mode === 'bands'} onClick={() => set({ mode: 'bands', bands: bands.length ? bands : [{ minPercent: 90, marksPercent: 100 }] })}>
              By bands
            </button>
          </div>
          {rule.mode === 'bands' && (
            <ul className="flex flex-col gap-1">
              {bands.map((b, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span className="small">From</span>
                  <input
                    className="input num w-20"
                    inputMode="decimal"
                    aria-label={`Band ${i + 1}: from attendance percent`}
                    defaultValue={b.minPercent}
                    onBlur={(e) => set({ bands: bands.map((x, j) => (j === i ? { ...x, minPercent: Number(e.target.value) || 0 } : x)) })}
                  />
                  <span className="small">% attendance, get</span>
                  <input
                    className="input num w-20"
                    inputMode="decimal"
                    aria-label={`Band ${i + 1}: share of the marks, percent`}
                    defaultValue={b.marksPercent}
                    onBlur={(e) => set({ bands: bands.map((x, j) => (j === i ? { ...x, marksPercent: Number(e.target.value) || 0 } : x)) })}
                  />
                  <span className="small">% of the marks</span>
                  <button type="button" className="btn btn-ghost min-w-[var(--tap)] px-2" aria-label={`Remove band ${i + 1}`} onClick={() => set({ bands: bands.filter((_, j) => j !== i) })}>
                    <Icon icon={X} size={16} />
                  </button>
                </li>
              ))}
              <li>
                <button type="button" className="btn btn-ghost" onClick={() => set({ bands: [...bands, { minPercent: 0, marksPercent: 0 }] })}>
                  <Icon icon={Plus} size={16} /> Add a band
                </button>
              </li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function MarksSummary({ marks, standing: st, onTarget }: { marks: CourseMarks; standing: MarksStanding; onTarget: (l: Letter | undefined) => void }) {
  const id = useId();
  const target = marks.target ? st.needed.find((n) => n.letter === marks.target) : undefined;
  const left = Math.max(0, st.total - st.graded);
  const finalLeft = marks.parts.filter((p) => p.final && !p.scores.length).reduce((n, p) => n + p.weight, 0);
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-[var(--rule)] pt-3">
      {Math.abs(st.total - 100) > 0.01 && <p className="small text-[var(--danger)]">The parts add up to {fmt(st.total)} marks, not 100. Check them against your course outline.</p>}
      <dl className="glance ruled" aria-live="polite">
        <dt>Secured so far</dt>
        <dd className="num items-baseline gap-1 text-lg font-bold">
          {fmt(st.secured)}
          <span className="small muted font-normal">of {fmt(st.graded)} marked</span>
        </dd>
        {st.projected && (
          <>
            <dt>At this pace</dt>
            <dd className="num items-baseline gap-1">
              <span className="font-bold">{st.projected.letter}</span>
              <span className="small muted">about {fmt(st.projected.marks)} of 100</span>
            </dd>
          </>
        )}
        <dt>Still to come</dt>
        <dd className="num">{fmt(left)} marks</dd>
      </dl>
      <label htmlFor={id} className="font-semibold">
        The grade I’m aiming for
      </label>
      <select id={id} className="input max-w-40" value={marks.target ?? ''} onChange={(e) => onTarget((e.target.value || undefined) as Letter | undefined)}>
        <option value="">Choose a grade</option>
        {GRADES.filter((g) => g.letter !== 'F').map((g) => (
          <option key={g.letter} value={g.letter}>
            {g.letter} ({g.marks})
          </option>
        ))}
      </select>
      {target && (
        <p className="wrap-safe" aria-live="polite">
          {target.secured
            ? `${target.letter} is secured already, whatever comes next.`
            : !target.reachable
              ? `${target.letter} is out of reach now: it needs ${fmt(target.marks)} more marks and only ${fmt(left)} are left.`
              : left === finalLeft && finalLeft > 0
                ? `For ${target.letter}, you need ${fmt(target.marks)} of ${fmt(finalLeft)} in the final.`
                : `For ${target.letter}, you need ${fmt(target.marks)} more marks from the ${fmt(left)} still to come: ${Math.ceil(target.average * 100)}% on average.`}
        </p>
      )}
      <details className="small">
        <summary className="min-h-[var(--tap)] cursor-pointer content-center text-[var(--accent)]">What every grade needs</summary>
        <dl className="glance ruled mt-1">
          {st.needed.map((n) => (
            <div key={n.letter} className="contents">
              <dt>
                {n.letter} <span className="muted">({n.floor}+)</span>
              </dt>
              <dd className="num">{n.secured ? 'Secured' : n.reachable ? `${fmt(n.marks)} more of ${fmt(left)}` : 'Out of reach'}</dd>
            </div>
          ))}
        </dl>
        <p className="muted mt-1">Grades by UIU’s bands. Marks not entered yet count as zero in “secured”; “at this pace” assumes the rest goes like what’s marked so far.</p>
      </details>
    </div>
  );
}
