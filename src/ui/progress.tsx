import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { CATALOG, setSetting } from '../db/repo';
import { findDepartment } from '../engine/catalog';
import { earnedCredits, gpa } from '../engine/grades';
import { priorError, standing, type PriorRecord, type TermResult } from '../engine/progress';
import type { TermCheckin } from './checkin';
import { Field } from './components';
import { useData } from './data';

const PRIOR = 'priorRecord';

/** The student's standing from the term check-ins and their record from before রুটিন, plus the credits graded so far. */
export function useStanding() {
  const data = useData();
  const dept = data.profile ? findDepartment(CATALOG, data.profile.departmentId) : undefined;
  const prior = useLiveQuery(async () => (await data.db.settings.get(PRIOR))?.value as PriorRecord | undefined, [data.db]);
  const checkins = useLiveQuery(
    async () => (await data.db.settings.where('key').startsWith('termCheckin:').toArray()).map((s) => s.value as TermCheckin).sort((a, b) => a.at.localeCompare(b.at)),
    [data.db],
  );
  const [editing, setEditing] = useState(false);
  const terms: TermResult[] = (checkins ?? [])
    .filter((c) => c.grades?.length)
    .map((c) => ({ credits: c.grades!.reduce((n, g) => n + g.credits, 0), gpa: gpa(c.grades!) ?? 0, earned: earnedCredits(c.grades!) }));
  const s = standing(prior, terms, dept?.degreeCredits);
  const graded = (prior?.credits ?? 0) + terms.reduce((n, t) => n + t.credits, 0);
  return { s, dept, prior, graded, termCount: terms.length, editing, setEditing };
}

/** CGPA so far and progress towards the degree, from the term check-ins and what came before রুটিন. */
export function ProgressSection() {
  const { s, dept, prior, termCount, editing, setEditing } = useStanding();

  return (
    <section className="card pad flex min-w-0 flex-col gap-3" aria-labelledby="s-progress">
      <h2 id="s-progress" className="h2">
        Your degree
      </h2>
      <dl className="glance">
        <dt>CGPA</dt>
        <dd className="num font-semibold">{s.cgpa !== undefined ? s.cgpa.toFixed(2) : 'Not yet: enter grades after a term, or your record so far'}</dd>
        <dt>Credits earned</dt>
        <dd className="num">
          {s.earned}
          {dept?.degreeCredits ? ` of ${dept.degreeCredits}` : ''}
          {s.remaining !== undefined && s.remaining > 0 ? ` · ${s.remaining} to go` : ''}
        </dd>
        {dept?.minCgpa !== undefined && (
          <>
            <dt>To graduate</dt>
            <dd>CGPA {dept.minCgpa.toFixed(2)} or more</dd>
          </>
        )}
      </dl>
      {s.progress !== undefined && (
        <div>
          <div
            role="progressbar"
            aria-label="Degree progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(s.progress * 100)}
            className="degree-bar"
            style={{ ['--p' as string]: `${s.progress * 100}%` }}
          />
          <p className="small muted mt-1">{Math.round(s.progress * 100)}% of the degree</p>
        </div>
      )}
      {!dept?.degreeCredits && <p className="small muted">Your programme doesn't publish its total credits, so progress can't be shown yet.</p>}
      {termCount > 0 && (
        <p className="small muted">A course you retake counts once for each attempt here, so check your official result sheet for the final figure.</p>
      )}
      {editing ? (
        <PriorForm prior={prior} onDone={() => setEditing(false)} />
      ) : (
        <button type="button" className="btn self-start" onClick={() => setEditing(true)}>
          {prior ? 'Edit your record before রুটিন' : 'Add your record before রুটিন'}
        </button>
      )}
    </section>
  );
}

function PriorForm({ prior, onDone }: { prior?: PriorRecord; onDone: () => void }) {
  const data = useData();
  const [credits, setCredits] = useState(prior ? String(prior.credits) : '');
  const [cgpa, setCgpa] = useState(prior ? String(prior.cgpa) : '');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = { credits: Number(credits), cgpa: Number(cgpa || 0) };
    const wrong = priorError(p);
    if (wrong) return setError(wrong);
    await setSetting(data.db, PRIOR, p);
    onDone();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate aria-label="Your record before রুটিন">
      <p className="small muted">From your latest result sheet: the credits you had completed and your CGPA, before your first term in রুটিন.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Credits completed">{(id) => <input id={id} className="input num" inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} />}</Field>
        <Field label="CGPA">{(id) => <input id={id} className="input num" inputMode="decimal" value={cgpa} onChange={(e) => setCgpa(e.target.value)} placeholder="e.g. 3.45" />}</Field>
      </div>
      {error && (
        <p role="alert" className="font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary">
          Save
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
