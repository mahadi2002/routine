import { Pencil, Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { saveCourse } from '../db/repo';
import { markStanding, type MarkEntry } from '../engine/markCalc';
import { COMPONENT_SUGGESTIONS, POLICY_SOURCE, publishedScheme, type MarkComponent } from '../engine/markSchemes';
import type { Course } from '../engine/types';
import { Toggle, useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';

/**
 * Course page › Marks so far: the continuous-assessment marks UIU teachers publish during the term, and what the
 * final exam must bring for each grade. The split is the department's published one, or the course outline's.
 */
export function MarksSection({ course }: { course: Course }) {
  const data = useData();
  const published = publishedScheme(data.profile?.departmentId, course.kind);
  const components = course.marks?.components ?? published?.components;
  const [editing, setEditing] = useState(false);
  const save = (marks: Course['marks']) => saveCourse(data.db, { ...course, marks });

  return (
    <section aria-labelledby="marks-h" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="marks-h" className="h2">
        Marks so far
      </h2>
      {editing || !components ? (
        <SplitEditor
          initial={components}
          published={!!published}
          onSave={(c) => {
            void save({ components: c, entries: course.marks?.entries ?? [] });
            setEditing(false);
          }}
          onReset={
            published && course.marks?.components
              ? () => {
                  void save({ entries: course.marks?.entries ?? [] });
                  setEditing(false);
                }
              : undefined
          }
          onCancel={components ? () => setEditing(false) : undefined}
        />
      ) : (
        <MarksLedger course={course} components={components} source={course.marks?.components ? undefined : published?.source} onEdit={() => setEditing(true)} onSave={save} />
      )}
    </section>
  );
}

function MarksLedger({
  course,
  components,
  source,
  onEdit,
  onSave,
}: {
  course: Course;
  components: readonly MarkComponent[];
  source?: string;
  onEdit: () => void;
  onSave: (m: Course['marks']) => Promise<void>;
}) {
  const entries = course.marks?.entries ?? [];
  const byId = new Map(entries.map((e) => [e.componentId, e]));
  const st = markStanding(components, entries);
  const put = (e: MarkEntry | null, id: string) =>
    void onSave({ ...course.marks, entries: [...entries.filter((x) => x.componentId !== id), ...(e ? [e] : [])] });
  const shown = st.needed.filter((n) => n.final > 0 && n.reachable);
  const secured = st.needed.filter((n) => n.final === 0);
  const outOfReach = st.needed.filter((n) => !n.reachable);

  return (
    <>
      <ul className="flex min-w-0 flex-col">
        {components
          .filter((c) => !c.final)
          .map((c) => (
            <MarkRow key={c.id} component={c} entry={byId.get(c.id)} onChange={(e) => put(e, c.id)} />
          ))}
        {components
          .filter((c) => c.final)
          .map((c) => (
            <li key={c.id} className="flex min-h-[var(--tap)] flex-wrap items-center gap-x-3 border-t border-[var(--rule)] py-1.5">
              <span className="min-w-0 flex-1 font-semibold">
                {c.label} <span className="small muted font-normal">· {c.weight}%</span>
              </span>
              <span className="small muted">Results come after the term</span>
            </li>
          ))}
      </ul>
      <dl className="glance ruled" aria-live="polite">
        <dt>So far</dt>
        <dd className="num items-baseline gap-1 text-lg font-bold">
          {st.soFar}
          <span className="small muted font-normal">of {st.soFarOf}</span>
        </dd>
        {st.soFarOf < st.continuousOf && (
          <>
            <dt>Still to come</dt>
            <dd className="num">{st.continuousOf - st.soFarOf} marks before the final</dd>
          </>
        )}
      </dl>
      {st.finalOf > 0 && st.soFarOf > 0 && (
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="font-semibold">In the final ({st.finalOf} marks), you need</h3>
          {secured.length > 0 && <p className="small">Already secured, whatever the final: {secured.map((n) => n.letter).join(', ')}.</p>}
          {outOfReach.length > 0 && shown.length > 0 && (
            <p className="small muted">Out of reach on these marks, even with full marks in the final: {outOfReach.map((n) => n.letter).join(', ')}.</p>
          )}
          {shown.length ? (
            <dl className="glance ruled">
              {shown.map((n) => (
                <Need key={n.letter} letter={n.letter} final={n.final} of={st.finalOf} />
              ))}
            </dl>
          ) : (
            secured.length === 0 && <p className="small">Even full marks in the final won't reach a pass on these marks alone. Talk to your teacher.</p>
          )}
          <p className="small muted">Marks still to come count as zero here, so these figures only get easier. Grades by UIU's bands (A from 90, D from 55).</p>
        </div>
      )}
      <p className="small muted wrap-safe">
        {source ? (
          <>
            Split from your department's{' '}
            <a className="text-[var(--accent)] underline" href={source} target="_blank" rel="noopener noreferrer">
              published page
            </a>
            . Your course outline wins if it differs.
          </>
        ) : (
          'Split from your course outline.'
        )}{' '}
        <button type="button" className="inline-flex min-h-[var(--tap)] items-center gap-1 align-middle text-[var(--accent)] underline" onClick={onEdit}>
          <Icon icon={Pencil} size={14} /> Change the split
        </button>
      </p>
    </>
  );
}

function Need({ letter, final, of }: { letter: string; final: number; of: number }) {
  return (
    <>
      <dt>{letter}</dt>
      <dd className="num items-baseline gap-1">
        {final}
        <span className="small muted">of {of}</span>
      </dd>
    </>
  );
}

function MarkRow({ component: c, entry, onChange }: { component: MarkComponent; entry?: MarkEntry; onChange: (e: MarkEntry | null) => void }) {
  const id = useId();
  const [got, setGot] = useState(entry ? String(entry.got) : '');
  const [outOf, setOutOf] = useState(entry ? String(entry.outOf) : String(c.weight));
  const commit = () => {
    const g = Number(got);
    const o = Number(outOf);
    if (got.trim() === '') return onChange(null);
    if (Number.isFinite(g) && Number.isFinite(o) && o > 0 && g >= 0) onChange({ componentId: c.id, got: Math.min(g, o), outOf: o });
  };
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] py-1.5">
      <label htmlFor={`${id}-got`} className="min-w-0 flex-1 basis-40 font-semibold">
        {c.label} <span className="small muted font-normal">· {c.weight}%</span>
      </label>
      <span className="flex items-center gap-1.5">
        <input id={`${id}-got`} className="input num w-20" inputMode="decimal" placeholder="—" value={got} onChange={(e) => setGot(e.target.value)} onBlur={commit} />
        <label htmlFor={`${id}-of`} className="small muted">
          out of
        </label>
        <input id={`${id}-of`} className="input num w-20" inputMode="decimal" value={outOf} onChange={(e) => setOutOf(e.target.value)} onBlur={commit} />
      </span>
    </li>
  );
}

interface Draft {
  key: number;
  label: string;
  weight: string;
  final: boolean;
}

function SplitEditor({
  initial,
  published,
  onSave,
  onReset,
  onCancel,
}: {
  initial?: readonly MarkComponent[];
  published: boolean;
  onSave: (c: MarkComponent[]) => void;
  onReset?: () => void;
  onCancel?: () => void;
}) {
  const toast = useToast();
  const listId = useId();
  const [rows, setRows] = useState<Draft[]>(() =>
    initial?.length ? initial.map((c, i) => ({ key: i, label: c.label, weight: String(c.weight), final: !!c.final })) : [{ key: 0, label: '', weight: '', final: false }],
  );
  const total = rows.reduce((n, r) => n + (Number(r.weight) || 0), 0);
  const set = (key: number, patch: Partial<Draft>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const submit = () => {
    const filled = rows.filter((r) => r.label.trim() && Number(r.weight) > 0);
    if (Math.abs(total - 100) > 0.01 || filled.length !== rows.length) return toast('Give every part a name and a weight, adding up to 100%.');
    onSave(filled.map((r, i) => ({ id: `c${i}-${r.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label: r.label.trim(), weight: Number(r.weight), ...(r.final ? { final: true } : {}) })));
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="small wrap-safe">
        {published ? 'Set your own split if your course outline differs from the department’s.' : 'Your department doesn’t publish a marks split, and teachers can set their own.'} Copy
        it from your course outline. UIU’s{' '}
        <a className="text-[var(--accent)] underline" href={POLICY_SOURCE} target="_blank" rel="noopener noreferrer">
          grading policy
        </a>{' '}
        names the parts, not their weights.
      </p>
      <datalist id={listId}>
        {COMPONENT_SUGGESTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <ul className="flex min-w-0 flex-col">
        {rows.map((r, i) => (
          <li key={r.key} className="grid min-w-0 grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-t border-[var(--rule)] py-1.5 sm:grid-cols-[minmax(0,1fr)_6rem_auto_auto]">
            <label className="col-span-3 min-w-0 sm:col-span-1">
              <span className="sr-only">Part {i + 1}</span>
              <input className="input" list={listId} placeholder="e.g. Mid-term" value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} />
            </label>
            <label className="flex items-center gap-1">
              <span className="sr-only">Weight of {r.label || `part ${i + 1}`}, percent</span>
              <input className="input num w-full" inputMode="decimal" placeholder="0" value={r.weight} onChange={(e) => set(r.key, { weight: e.target.value })} />
              <span aria-hidden="true">%</span>
            </label>
            <Toggle checked={r.final} onChange={(v) => set(r.key, { final: v })} label="Final exam" />
            <button type="button" className="btn btn-ghost min-w-[var(--tap)] px-2" aria-label={`Remove ${r.label || `part ${i + 1}`}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
              <Icon icon={X} size={18} />
            </button>
          </li>
        ))}
      </ul>
      <p className={`small num ${Math.abs(total - 100) > 0.01 ? 'text-[var(--danger)]' : 'muted'}`} aria-live="polite">
        Total {total}% of 100%
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => setRows((all) => [...all, { key: Math.max(0, ...all.map((x) => x.key)) + 1, label: '', weight: '', final: false }])}>
          <Icon icon={Plus} /> Add a part
        </button>
        <button type="button" className="btn btn-primary" onClick={submit}>
          Save split
        </button>
        {onReset && (
          <button type="button" className="btn btn-ghost" onClick={onReset}>
            Use the department’s split
          </button>
        )}
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
