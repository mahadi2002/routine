import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CATALOG } from '../../db/repo';
import { findDepartment } from '../../engine/catalog';
import {
  ACADEMIC_POLICY_SOURCE,
  ADMISSION_FEE,
  CAUTION_MONEY,
  feeSchedule,
  FEES_SOURCE,
  NO_WAIVER_COURSE,
  PARTIAL_PAYMENT,
  taka,
  trimesterFees,
  WAIVER_POLICY_SOURCE,
  WAIVER_RULES,
  type RetakeRate,
} from '../../engine/fees';
import { calculate, neededGpa, type CalcRow } from '../../engine/gradeCalc';
import { GRADES, type Letter } from '../../engine/grades';
import { termWord, useCourseCredits } from '../catalogHooks';
import { Field, Toggle, useTabs } from '../components';
import { useSection } from '../hooks';
import { useData } from '../data';
import { Icon } from '../icons';
import { useStanding } from '../progress';
import { ViewHeader } from './shared';

type Tab = 'gpa' | 'cgpa' | 'fees';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'gpa', label: 'GPA' },
  { id: 'cgpa', label: 'CGPA' },
  { id: 'fees', label: 'Tuition fees' },
];

interface Row {
  key: number;
  name: string;
  credits: string;
  letter: Letter | '';
  retake: boolean;
  previous: Letter | '';
}

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

/** GPA for a term, CGPA overall, and a term's tuition fees. */
export function CalculatorView() {
  const data = useData();
  const credits = useCourseCredits();
  const section = useSection();
  const [tab, setTab] = useState<Tab>(section === 'fees' || section === 'cgpa' ? section : 'gpa');
  useEffect(() => {
    if (section === 'fees' || section === 'cgpa') setTab(section);
  }, [section]);
  const tabs = useTabs(
    TABS.map((t) => t.id),
    tab,
    setTab,
  );
  // This term's courses, shared by the GPA and CGPA tabs. Credits come from the curriculum, which loads after the
  // page opens, so the rows follow it until the student changes one.
  const courses = data.courses.filter((c) => !c.hidden);
  const termRows = (): Row[] => courses.map((c, i) => ({ key: i, name: c.code, credits: String(credits.get(c.id) ?? 3), letter: '', retake: false, previous: '' }));
  const [rows, setRowsNow] = useState<Row[]>(termRows);
  const edited = useRef(false);
  const setRows = (f: (r: Row[]) => Row[]) => {
    edited.current = true;
    setRowsNow(f);
  };
  const loaded = courses.map((c) => `${c.id}:${credits.get(c.id)}`).join();
  useEffect(() => {
    if (!edited.current) setRowsNow(termRows());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded` stands for the courses and their credits.
  }, [loaded]);
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Calculator" sub="Your GPA for a term, your CGPA overall, and what a term costs." />
      <div {...tabs.list} aria-label="Calculators" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button key={t.id} type="button" {...tabs.tab(t.id)} className={`btn ${tab === t.id ? 'btn-primary' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div {...tabs.panel} className="flex min-w-0 flex-col gap-[var(--space)] outline-none">
        {tab === 'gpa' && <GpaTab rows={rows} setRows={setRows} />}
        {tab === 'cgpa' && <CgpaTab rows={rows} setRows={setRows} />}
        {tab === 'fees' && <FeeCalculator />}
      </div>
    </div>
  );
}

type RowsProps = { rows: Row[]; setRows: (f: (r: Row[]) => Row[]) => void };

const filledRows = (rows: Row[]): CalcRow[] =>
  rows
    .filter((r) => r.letter && Number(r.credits) > 0)
    .map((r) => ({ credits: Number(r.credits), letter: r.letter as Letter, previous: r.retake && r.previous ? r.previous : undefined }));

function GpaTab({ rows, setRows }: RowsProps) {
  const set = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const result = calculate(filledRows(rows));
  const graded = filledRows(rows).reduce((n, r) => n + r.credits, 0);
  return (
    <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="gpa-h">
      <h2 id="gpa-h" className="h2">
        GPA for a term
      </h2>
      <p className="small muted wrap-safe">
        Every course you took that term counts, weighted by its credits. An F counts as 0.00 with its credits, and a retake counts like any other course.
      </p>
      <div aria-hidden="true" className="small grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_var(--tap)] gap-2 font-semibold text-[var(--muted)]">
        <span>Course</span>
        <span>Credits</span>
        <span>Grade</span>
      </div>
      <ul className="flex flex-col">
        {rows.map((r, i) => (
          <li key={r.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_var(--tap)] items-center gap-2 border-t border-[var(--rule)] py-2">
            <label className="min-w-0">
              <span className="sr-only">Course {i + 1}</span>
              <input className="input" placeholder={`Course ${i + 1}`} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} />
            </label>
            <label>
              <span className="sr-only">Credits for {r.name || `course ${i + 1}`}</span>
              <input className="input num" type="number" inputMode="decimal" min={0} max={6} step={0.5} value={r.credits} onChange={(e) => set(r.key, { credits: e.target.value })} />
            </label>
            <GradeSelect label={`Grade for ${r.name || `course ${i + 1}`}`} value={r.letter} onChange={(letter) => set(r.key, { letter })} />
            <button type="button" className="btn btn-ghost min-w-[var(--tap)] px-2" aria-label={`Remove ${r.name || `course ${i + 1}`}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
              <Icon icon={X} size={18} />
            </button>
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
        <dt>GPA</dt>
        <dd className="num text-lg font-bold">{result.termGpa !== undefined ? result.termGpa.toFixed(2) : 'Choose a grade for each course'}</dd>
        {graded > 0 && (
          <>
            <dt>Credits</dt>
            <dd className="num">{graded}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

function CgpaTab({ rows, setRows }: RowsProps) {
  const { s, graded } = useStanding();
  const [current, setCurrentNow] = useState({ cgpa: s.cgpa?.toFixed(2) ?? '', credits: graded ? String(graded) : '' });
  // The record loads after the first render on a fresh open: fill it in when it arrives, unless the student has started typing.
  const typed = useRef(false);
  const setCurrent = (next: typeof current) => {
    typed.current = true;
    setCurrentNow(next);
  };
  useEffect(() => {
    if (!typed.current && s.cgpa !== undefined && graded) setCurrentNow({ cgpa: s.cgpa.toFixed(2), credits: String(graded) });
  }, [s.cgpa, graded]);
  const [target, setTarget] = useState('');
  const set = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const cur = num(current.cgpa) !== undefined && num(current.credits) ? { cgpa: num(current.cgpa)!, credits: num(current.credits)! } : undefined;
  const validCur = cur && cur.cgpa >= 0 && cur.cgpa <= 4 && cur.credits > 0 ? cur : undefined;
  const result = calculate(filledRows(rows), validCur);
  const newCredits = rows.filter((r) => !r.retake && Number(r.credits) > 0).reduce((n, r) => n + Number(r.credits), 0);
  const t = num(target);
  const need = validCur && t !== undefined && t > 0 && t <= 4 ? neededGpa(validCur, newCredits, t) : undefined;
  const withGrades = rows.filter((r) => r.letter && Number(r.credits) > 0);

  return (
    <>
      <section className="card pad flex min-w-0 flex-col gap-3" aria-labelledby="cgpa-record">
        <h2 id="cgpa-record" className="h2">
          Your CGPA so far
        </h2>
        <p className="small muted wrap-safe">
          CGPA is the credit-weighted average of every course you’ve completed, across all terms. Filled in from your Profile when you’ve entered your record there.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="CGPA">
            {(id) => <input id={id} className="input num" inputMode="decimal" placeholder="e.g. 3.45" value={current.cgpa} onChange={(e) => setCurrent({ ...current, cgpa: e.target.value })} />}
          </Field>
          <Field label="Credits it covers" hint="As your result sheet counts them.">
            {(id) => <input id={id} className="input num" inputMode="decimal" placeholder="e.g. 60" value={current.credits} onChange={(e) => setCurrent({ ...current, credits: e.target.value })} />}
          </Field>
        </div>
        {cur && !validCur && <p className="small text-[var(--danger)]">Enter a CGPA from 0.00 to 4.00 and the credits behind it.</p>}
      </section>

      <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="cgpa-term">
        <h2 id="cgpa-term" className="h2">
          After this term
        </h2>
        {withGrades.length ? (
          <ul className="flex flex-col">
            {withGrades.map((r) => (
              <li key={r.key} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="num font-semibold">{r.name || 'Course'}</span> <span className="small muted">· {r.credits} cr · {r.letter}</span>
                </span>
                <label className="small flex min-h-[var(--tap)] items-center gap-2">
                  <input type="checkbox" className="h-5 w-5" checked={r.retake} onChange={(e) => set(r.key, { retake: e.target.checked })} />
                  Retake
                </label>
                {r.retake && <GradeSelect label={`Earlier grade for ${r.name || 'this course'}`} value={r.previous} onChange={(previous) => set(r.key, { previous })} placeholder="Earlier grade" />}
                {r.retake && !r.previous && (
                  <p className="small basis-full text-[var(--warn-text)]" role="status">
                    Choose the earlier grade. Until then this counts as a new course, with its credits added.
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">Enter this term’s grades on the GPA tab first.</p>
        )}
        <dl className="glance ruled mt-2" aria-live="polite">
          <dt>New CGPA</dt>
          <dd className="num text-lg font-bold">{validCur ? (result.cgpa?.toFixed(2) ?? '—') : 'Enter your CGPA so far'}</dd>
          {validCur && (
            <>
              <dt>Credits it covers</dt>
              <dd className="num">{result.credits}</dd>
            </>
          )}
        </dl>
        <p className="small muted wrap-safe">
          A retake replaces the earlier grade here without adding credits. UIU’s published pages don’t say exactly how a retake counts, so check your result sheet.
        </p>
      </section>

      <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="cgpa-target">
        <h2 id="cgpa-target" className="h2">
          Aiming for a CGPA
        </h2>
        <Field label="Target CGPA" hint={validCur ? `Over the ${newCredits} new credits this term.` : 'Enter your CGPA so far first.'}>
          {(id) => <input id={id} className="input num max-w-40" inputMode="decimal" placeholder="e.g. 3.50" value={target} onChange={(e) => setTarget(e.target.value)} />}
        </Field>
        {need && (
          <p className="wrap-safe" aria-live="polite">
            {need.gpa === 0
              ? `You’re at ${t!.toFixed(2)} or above already.`
              : need.reachable
                ? `You need a GPA of ${need.gpa.toFixed(2)} or more this term.`
                : `Not this term: it would need a GPA of ${need.gpa.toFixed(2)}, above the 4.00 maximum. It can take a few terms.`}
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
  const [programme, setProgramme] = useState(data.profile?.departmentId ?? CATALOG.schools[0]!.departments[0]!.id);
  const published = feeSchedule(programme);
  const split = data.courses.filter((c) => !c.hidden).reduce(
    (acc, c) => {
      const cr = credits.get(c.id) ?? 0;
      return NO_WAIVER_COURSE.test(c.title) ? { ...acc, noWaiver: acc.noWaiver + cr } : { ...acc, regular: acc.regular + cr };
    },
    { regular: 0, noWaiver: 0 },
  );
  const [form, setForm] = useState(() => ({
    credits: split.regular ? String(split.regular) : '',
    noWaiver: split.noWaiver ? String(split.noWaiver) : '',
    retake: '',
    retakeRate: 0.5 as RetakeRate,
    waiver: 0,
    other: '',
    firstTerm: data.profile?.termNumber === 1,
    perCredit: '',
    termFee: '',
  }));
  // The credits follow the curriculum as it loads, until the student changes them.
  const creditsEdited = useRef(false);
  useEffect(() => {
    if (!creditsEdited.current) setForm((v) => ({ ...v, credits: split.regular ? String(split.regular) : '', noWaiver: split.noWaiver ? String(split.noWaiver) : '' }));
  }, [split.regular, split.noWaiver]);
  const dept = findDepartment(CATALOG, programme);
  const term = termWord(dept);
  const schedule = { ...published, perCredit: Number(form.perCredit) || published.perCredit, termFee: Number(form.termFee) || published.termFee };
  const waiver = form.waiver === -1 ? Math.min(100, Math.max(0, Number(form.other) || 0)) : form.waiver;
  const regular = Number(form.credits) || 0;
  const noWaiver = Number(form.noWaiver) || 0;
  const f = trimesterFees({ schedule, credits: regular, noWaiverCredits: noWaiver, retakeCredits: Number(form.retake) || 0, retakeRate: form.retakeRate, waiverPercent: waiver, firstTerm: form.firstTerm });
  const minCredits = dept?.level === 'graduate' ? WAIVER_RULES.minCreditsGraduate : programme === 'pharmacy' ? WAIVER_RULES.minCreditsPharmacy : WAIVER_RULES.minCredits;
  const totalCredits = regular + noWaiver + (Number(form.retake) || 0);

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
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Course credits" hint="Taken for the first time.">
            {(id) => <input id={id} className="input num" type="number" inputMode="decimal" min={0} step={0.5} value={form.credits} onChange={(e) => ((creditsEdited.current = true), setForm({ ...form, credits: e.target.value }))} />}
          </Field>
          <Field label="Thesis, project, internship" hint="FYDP and the like: no waiver.">
            {(id) => <input id={id} className="input num" type="number" inputMode="decimal" min={0} step={0.5} placeholder="0" value={form.noWaiver} onChange={(e) => ((creditsEdited.current = true), setForm({ ...form, noWaiver: e.target.value }))} />}
          </Field>
          <Field label="Retake or repeat credits" hint="No waiver.">
            {(id) => <input id={id} className="input num" type="number" inputMode="decimal" min={0} step={0.5} placeholder="0" value={form.retake} onChange={(e) => setForm({ ...form, retake: e.target.value })} />}
          </Field>
        </div>
        {Number(form.retake) > 0 && (
          <div role="group" aria-labelledby="fee-retake" className="flex min-w-0 flex-col gap-1.5">
            <p id="fee-retake" className="font-semibold">
              Retake fee
            </p>
            <div className="flex flex-wrap gap-1.5">
              {([0.5, 1] as const).map((r) => (
                <button key={r} type="button" className={`chip ${form.retakeRate === r ? 'is-on' : ''}`} aria-pressed={form.retakeRate === r} onClick={() => setForm({ ...form, retakeRate: r })}>
                  {r === 0.5 ? 'Half (first retake)' : 'Full'}
                </button>
              ))}
            </div>
            <p className="small muted wrap-safe">
              UIU’s pages differ: the{' '}
              <a className="text-[var(--accent)] underline" href={FEES_SOURCE} target="_blank" rel="noopener noreferrer">
                fees page
              </a>{' '}
              gives a first retake half off, while the{' '}
              <a className="text-[var(--accent)] underline" href={ACADEMIC_POLICY_SOURCE} target="_blank" rel="noopener noreferrer">
                academic policy
              </a>{' '}
              says retakes and repeats pay in full. Your payment slip settles it.
            </p>
          </div>
        )}
        <div role="group" aria-labelledby="fee-waiver" className="flex min-w-0 flex-col gap-1.5">
          <p id="fee-waiver" className="font-semibold">
            Your waiver or scholarship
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
          {waiver > 0 && (
            <ul className="small flex list-disc flex-col gap-0.5 pl-5">
              <li>Most cover course tuition only, never thesis, project, internship, retakes or repeats; not the {term} fee either, unless yours says so.</li>
              <li>
                To keep it, most waivers need a GPA of {WAIVER_RULES.keepWaiverGpa.toFixed(2)} last {term}, and merit scholarships {WAIVER_RULES.keepScholarshipGpa.toFixed(2)}.
              </li>
              <li className={totalCredits > 0 && totalCredits < minCredits ? 'text-[var(--danger)]' : ''}>
                You need at least {minCredits} credits this {term} for it to apply{totalCredits > 0 && totalCredits < minCredits ? `; you have ${totalCredits}` : ''}.
              </li>
              <li>
                With more than one, only the best applies.{' '}
                <a className="text-[var(--accent)] underline" href={WAIVER_POLICY_SOURCE} target="_blank" rel="noopener noreferrer">
                  Waiver policy
                </a>
              </li>
            </ul>
          )}
        </div>
        <Toggle
          checked={form.firstTerm}
          onChange={(v) => setForm({ ...form, firstTerm: v })}
          label={`My first ${term}`}
          description={`Adds the admission fee (${taka(ADMISSION_FEE)}) and refundable caution money (${taka(CAUTION_MONEY)}).`}
        />
        <details className="small">
          <summary className="min-h-[var(--tap)] cursor-pointer content-center text-[var(--accent)]">My batch pays a different rate</summary>
          <p className="muted mt-1 wrap-safe">
            These are UIU’s current published rates. Earlier batches may pay different ones; your payment slip shows yours.
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="Fee per credit">
              {(id) => <input id={id} className="input num" inputMode="decimal" placeholder={String(published.perCredit)} value={form.perCredit} onChange={(e) => setForm({ ...form, perCredit: e.target.value })} />}
            </Field>
            <Field label={`${term === 'semester' ? 'Semester' : 'Trimester'} fee`}>
              {(id) => <input id={id} className="input num" inputMode="decimal" placeholder={String(published.termFee)} value={form.termFee} onChange={(e) => setForm({ ...form, termFee: e.target.value })} />}
            </Field>
          </div>
        </details>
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
          {taka(PARTIAL_PAYMENT)} before registering for courses, then the rest in instalments. Rates from UIU’s{' '}
          <a className="text-[var(--accent)] underline" href={FEES_SOURCE} target="_blank" rel="noopener noreferrer">
            Tuition Fees &amp; Waivers
          </a>{' '}
          page, checked 1 Nov 2026. UIU can change fees without notice, so your payment slip is what counts.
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
