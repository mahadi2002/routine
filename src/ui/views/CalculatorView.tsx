import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { CATALOG } from '../../db/repo';
import { findDepartment } from '../../engine/catalog';
import { ADMISSION_FEE, CAUTION_MONEY, feeSchedule, FEES_SOURCE, PARTIAL_PAYMENT, taka, trimesterFees } from '../../engine/fees';
import { calculate, neededGpa, type CalcRow } from '../../engine/gradeCalc';
import { GRADES, type Letter } from '../../engine/grades';
import { termWord, useCourseCredits } from '../catalogHooks';
import { Field, Toggle, useTabs } from '../components';
import { useData } from '../data';
import { Icon } from '../icons';
import { useStanding } from '../progress';
import { ViewHeader } from './shared';

type Tab = 'grades' | 'fees';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'grades', label: 'CGPA / GPA' },
  { id: 'fees', label: 'Tuition fees' },
];

/** Two quick calculators: grades (term GPA, new CGPA, what's needed) and one term's tuition fees. */
export function CalculatorView() {
  const [tab, setTab] = useState<Tab>('grades');
  const tabs = useTabs(
    TABS.map((t) => t.id),
    tab,
    setTab,
  );
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Calculator" sub="Work out a GPA, your CGPA after this term, or what this term costs." />
      <div {...tabs.list} aria-label="Calculators" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button key={t.id} type="button" {...tabs.tab(t.id)} className={`btn ${tab === t.id ? 'btn-primary' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div {...tabs.panel} className="flex min-w-0 flex-col gap-[var(--space)] outline-none">
        {tab === 'grades' ? <GradeCalculator /> : <FeeCalculator />}
      </div>
    </div>
  );
}

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

interface Row {
  key: number;
  name: string;
  credits: string;
  letter: Letter | '';
  retake: boolean;
  previous: Letter | '';
}

function GradeCalculator() {
  const data = useData();
  const credits = useCourseCredits();
  const { s, graded } = useStanding();
  const [current, setCurrent] = useState({ cgpa: s.cgpa?.toFixed(2) ?? '', credits: graded ? String(graded) : '' });
  // This term's courses to start with; any row can be edited, removed or added.
  const [rows, setRows] = useState<Row[]>(() =>
    data.courses.map((c, i) => ({ key: i, name: c.code, credits: String(credits.get(c.id) ?? 3), letter: '', retake: false, previous: '' })),
  );
  const [target, setTarget] = useState('');
  const set = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const filled: CalcRow[] = rows
    .filter((r) => r.letter && Number(r.credits) > 0)
    .map((r) => ({ credits: Number(r.credits), letter: r.letter as Letter, previous: r.retake && r.previous ? r.previous : undefined }));
  const cur = num(current.cgpa) !== undefined && num(current.credits) ? { cgpa: num(current.cgpa)!, credits: num(current.credits)! } : undefined;
  const validCur = cur && cur.cgpa >= 0 && cur.cgpa <= 4 && cur.credits > 0 ? cur : undefined;
  const result = calculate(filled, validCur);
  const newCredits = rows.filter((r) => !r.retake && Number(r.credits) > 0).reduce((n, r) => n + Number(r.credits), 0);
  const t = num(target);
  const need = validCur && t !== undefined && t > 0 && t <= 4 ? neededGpa(validCur, newCredits, t) : undefined;

  return (
    <>
      <section className="card pad flex min-w-0 flex-col gap-3" aria-labelledby="calc-record">
        <h2 id="calc-record" className="h2">
          Your record so far
        </h2>
        <p className="small muted">From your Profile when you've entered it. Leave empty to work out a term GPA only.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Current CGPA">
            {(id) => <input id={id} className="input num" inputMode="decimal" placeholder="e.g. 3.45" value={current.cgpa} onChange={(e) => setCurrent({ ...current, cgpa: e.target.value })} />}
          </Field>
          <Field label="Credits counted in it">
            {(id) => <input id={id} className="input num" inputMode="decimal" placeholder="e.g. 60" value={current.credits} onChange={(e) => setCurrent({ ...current, credits: e.target.value })} />}
          </Field>
        </div>
        {cur && !validCur && <p className="small text-[var(--danger)]">Enter a CGPA from 0.00 to 4.00 and the credits behind it.</p>}
      </section>

      <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="calc-term">
        <h2 id="calc-term" className="h2">
          This term
        </h2>
        <ul className="flex flex-col">
          {rows.map((r, i) => (
            <li key={r.key} className="flex min-w-0 flex-col gap-1.5 border-t border-[var(--rule)] py-2">
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem_6rem_auto] items-center gap-2">
                <label className="min-w-0">
                  <span className="sr-only">Course {i + 1}</span>
                  <input className="input" placeholder={`Course ${i + 1}`} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} />
                </label>
                <label>
                  <span className="sr-only">Credits for {r.name || `course ${i + 1}`}</span>
                  <input className="input num" type="number" inputMode="decimal" min={0} max={6} step={0.5} value={r.credits} onChange={(e) => set(r.key, { credits: e.target.value })} />
                </label>
                <GradeSelect label={`Grade for ${r.name || `course ${i + 1}`}`} value={r.letter} onChange={(letter) => set(r.key, { letter })} />
                <button
                  type="button"
                  className="btn btn-ghost min-w-[var(--tap)] px-2"
                  aria-label={`Remove ${r.name || `course ${i + 1}`}`}
                  onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                >
                  <Icon icon={X} size={18} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="small flex min-h-[var(--tap)] items-center gap-2">
                  <input type="checkbox" className="h-5 w-5" checked={r.retake} onChange={(e) => set(r.key, { retake: e.target.checked })} />
                  Retake
                </label>
                {r.retake && <GradeSelect label={`Earlier grade for ${r.name || `course ${i + 1}`}`} value={r.previous} onChange={(previous) => set(r.key, { previous })} placeholder="Earlier grade" />}
              </div>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn self-start"
          onClick={() => setRows((all) => [...all, { key: Math.max(0, ...all.map((r) => r.key)) + 1, name: '', credits: '3', letter: '', retake: false, previous: '' }])}
        >
          <Icon icon={Plus} /> Add a course
        </button>
        <dl className="glance ruled mt-2" aria-live="polite">
          <dt>Term GPA</dt>
          <dd className="num text-lg font-bold">{result.termGpa !== undefined ? result.termGpa.toFixed(2) : 'Pick grades above'}</dd>
          {validCur && (
            <>
              <dt>CGPA after this term</dt>
              <dd className="num text-lg font-bold">{result.cgpa?.toFixed(2)}</dd>
              <dt>Credits counted</dt>
              <dd className="num">{result.credits}</dd>
            </>
          )}
        </dl>
        <p className="small muted">A retake replaces the earlier grade in your CGPA without adding credits, as UIU counts only the latest grade.</p>
      </section>

      <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="calc-target">
        <h2 id="calc-target" className="h2">
          Aiming for a CGPA
        </h2>
        <Field label="Target CGPA" hint={validCur ? `Uses your record so far and the ${newCredits} new credits above.` : 'Enter your record so far first.'}>
          {(id) => <input id={id} className="input num max-w-40" inputMode="decimal" placeholder="e.g. 3.50" value={target} onChange={(e) => setTarget(e.target.value)} />}
        </Field>
        {need && (
          <p className="wrap-safe" aria-live="polite">
            {need.gpa === 0
              ? `You're above ${t!.toFixed(2)} already; any passing term keeps you close.`
              : need.reachable
                ? `You need a term GPA of ${need.gpa.toFixed(2)} or more over ${newCredits} credits.`
                : `Not reachable this term: it would take ${need.gpa.toFixed(2)}, above the 4.00 maximum. Spread it over more terms.`}
          </p>
        )}
      </section>
    </>
  );
}

function GradeSelect({ label, value, onChange, placeholder = 'Grade' }: { label: string; value: Letter | ''; onChange: (l: Letter | '') => void; placeholder?: string }) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as Letter | '')}>
        <option value="">{placeholder}</option>
        {GRADES.map((g) => (
          <option key={g.letter} value={g.letter}>
            {g.letter} ({g.points.toFixed(2)})
          </option>
        ))}
      </select>
    </label>
  );
}

const WAIVERS = [0, 20, 25, 50, 100];

function FeeCalculator() {
  const data = useData();
  const credits = useCourseCredits();
  const departments = CATALOG.schools.flatMap((s) => s.departments);
  const [programme, setProgramme] = useState(data.profile?.departmentId ?? departments[0]!.id);
  const [form, setForm] = useState(() => ({
    credits: String([...credits.values()].reduce((n, c) => n + c, 0) || ''),
    retake: '',
    waiver: 0,
    other: '',
    firstTerm: data.profile?.termNumber === 1,
  }));
  const dept = findDepartment(CATALOG, programme);
  const term = termWord(dept);
  const schedule = feeSchedule(programme);
  const waiver = form.waiver === -1 ? Math.min(100, Math.max(0, Number(form.other) || 0)) : form.waiver;
  const f = trimesterFees({ schedule, credits: Number(form.credits) || 0, retakeCredits: Number(form.retake) || 0, waiverPercent: waiver, firstTerm: form.firstTerm });

  return (
    <>
      <section className="card pad flex min-w-0 flex-col gap-3" aria-labelledby="fee-in">
        <h2 id="fee-in" className="h2">
          This {term}
        </h2>
        <Field label="Programme">
          {(id) => (
            <select id={id} className="input" value={programme} onChange={(e) => setProgramme(e.target.value)}>
              {CATALOG.schools.map((s) => (
                <optgroup key={s.id} label={s.name}>
                  {s.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.program ? `${d.program} · ` : ''}
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Credits (first attempt)" hint="Your courses this term, from the curriculum.">
            {(id) => <input id={id} className="input num" type="number" inputMode="decimal" min={0} step={0.5} value={form.credits} onChange={(e) => setForm({ ...form, credits: e.target.value })} />}
          </Field>
          <Field label="Retake credits" hint="Half fee, first retake only; no waiver.">
            {(id) => <input id={id} className="input num" type="number" inputMode="decimal" min={0} step={0.5} placeholder="0" value={form.retake} onChange={(e) => setForm({ ...form, retake: e.target.value })} />}
          </Field>
        </div>
        <div role="group" aria-labelledby="fee-waiver" className="flex min-w-0 flex-col gap-1.5">
          <p id="fee-waiver" className="font-semibold">
            Waiver or scholarship on tuition
          </p>
          <div className="flex flex-wrap gap-1.5">
            {WAIVERS.map((w) => (
              <button key={w} type="button" className={`chip ${form.waiver === w ? 'is-on' : ''}`} aria-pressed={form.waiver === w} onClick={() => setForm({ ...form, waiver: w })}>
                {w ? `${w}%` : 'None'}
              </button>
            ))}
            <button type="button" className={`chip ${form.waiver === -1 ? 'is-on' : ''}`} aria-pressed={form.waiver === -1} onClick={() => setForm({ ...form, waiver: -1 })}>
              Other
            </button>
          </div>
          {form.waiver === -1 && (
            <Field label="Waiver %">
              {(id) => <input id={id} className="input num max-w-32" type="number" inputMode="decimal" min={0} max={100} value={form.other} onChange={(e) => setForm({ ...form, other: e.target.value })} />}
            </Field>
          )}
        </div>
        <Toggle
          checked={form.firstTerm}
          onChange={(v) => setForm({ ...form, firstTerm: v })}
          label={`My first ${term}`}
          description={`Adds the admission fee (${taka(ADMISSION_FEE)}) and refundable caution money (${taka(CAUTION_MONEY)}).`}
        />
      </section>

      <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="fee-out">
        <h2 id="fee-out" className="h2">
          What it comes to
        </h2>
        <dl className="glance ruled" aria-live="polite">
          {f.lines.map((l) => (
            <FeeRow key={l.label} label={l.label} amount={l.amount} />
          ))}
          <dt className="font-semibold">Total</dt>
          <dd className="num justify-end text-lg font-bold">{taka(f.total)}</dd>
        </dl>
        <h3 className="mt-2 font-semibold">When to pay</h3>
        <dl className="glance ruled">
          {f.schedule.map((l) => (
            <FeeRow key={l.label} label={l.label} amount={l.amount} />
          ))}
        </dl>
        <p className="small muted wrap-safe">
          {taka(PARTIAL_PAYMENT)} before course registration, then the rest in instalments. Figures from UIU's{' '}
          <a className="text-[var(--accent)] underline" href={FEES_SOURCE} target="_blank" rel="noopener noreferrer">
            Tuition Fees &amp; Waivers
          </a>{' '}
          page (checked 1 Nov 2026). UIU can change fees without notice, so your payment slip is what counts.
        </p>
      </section>
    </>
  );
}

function FeeRow({ label, amount }: { label: string; amount: number }) {
  return (
    <>
      <dt className="wrap-safe">{label}</dt>
      <dd className={`num justify-end ${amount < 0 ? 'text-[var(--accent)]' : ''}`}>{taka(amount)}</dd>
    </>
  );
}
