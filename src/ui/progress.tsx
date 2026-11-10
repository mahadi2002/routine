import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import { CATALOG, setSetting } from '../db/repo';
import { degreeRequirement, findDepartment } from '../engine/catalog';
import { codeKey } from '../engine/catalog';
import { mergeRecord, type CourseRecord, type RecordEntry } from '../engine/degree';
import { priorError, recordStanding, type PriorRecord } from '../engine/progress';
import { useTermCourseCredits, type TermCheckin } from './checkin';
import { Field } from './components';
import { useData } from './data';

const PRIOR = 'priorRecord';
/** Credits the student says their degree needs, when their batch's figure isn't published here. */
const OWN_CREDITS = 'degreeCreditsOwn';
/** Courses the student marked on the degree page (done before রুটিন, or a grade by hand). */
export const COURSE_RECORD = 'courseRecord';

/**
 * Every course the student has done, one entry per course: term check-in grades and "I passed everything" terms
 * (latest term wins, so a retake replaces the earlier attempt), then the student's own marks.
 */
function useCourseRecord(): { record: CourseRecord; manual: CourseRecord; titles: Map<string, string> } {
  const data = useData();
  const current = useTermCourseCredits();
  const loaded = useLiveQuery(async () => {
    const [checkins, courses, manual] = await Promise.all([
      data.db.settings.where('key').startsWith('termCheckin:').toArray(),
      data.db.courses.toArray(),
      data.db.settings.get(COURSE_RECORD),
    ]);
    return { checkins, courses, manual: (manual?.value as CourseRecord | undefined) ?? {} };
  }, [data.db]);
  return useMemo(() => {
    if (!loaded) return { record: {}, manual: {}, titles: new Map() };
    const byId = new Map(loaded.courses.map((c) => [c.id, c]));
    const entries: RecordEntry[] = loaded.checkins.flatMap((s) => {
      const term = /(\d{3})/.exec(s.key)?.[1];
      const c = s.value as TermCheckin;
      // Saved before "I passed everything" listed its courses: this term's courses are still the ones it meant.
      const passedList = c.passed ?? (c.passedAll && !c.grades?.length && s.key === `termCheckin:${data.calendar.trimesterId}` ? current : []);
      return [
        ...(c.grades ?? []).map((g) => ({ ...g, letter: g.letter as RecordEntry['letter'] })),
        ...passedList.map((p) => ({ ...p, letter: undefined })),
      ].flatMap((g) => {
        const course = byId.get(g.courseId);
        return course ? [{ code: course.code, letter: g.letter, credits: g.credits, term }] : [];
      });
    });
    return { record: mergeRecord(entries, loaded.manual), manual: loaded.manual, titles: new Map(loaded.courses.map((c) => [codeKey(c.code), c.title])) };
  }, [loaded, current, data.calendar.trimesterId]);
}

/** The student's standing from the term check-ins and their record from before রুটিন, plus the credits graded so far. */
export function useStanding() {
  const data = useData();
  const dept = data.profile ? findDepartment(CATALOG, data.profile.departmentId) : undefined;
  const prior = useLiveQuery(async () => (await data.db.settings.get(PRIOR))?.value as PriorRecord | undefined, [data.db]);
  const checkins = useLiveQuery(
    async () => (await data.db.settings.where('key').startsWith('termCheckin:').toArray()).map((s) => s.value as TermCheckin).sort((a, b) => a.at.localeCompare(b.at)),
    [data.db],
  );
  const own = useLiveQuery(async () => ((await data.db.settings.get(OWN_CREDITS))?.value as number | null | undefined) ?? undefined, [data.db]);
  const req = degreeRequirement(dept, data.profile?.curriculumId);
  const batch = dept?.curricula.find((c) => c.id === data.profile?.curriculumId) ?? dept?.curricula[0];
  const credits = own ?? req.credits;
  const [editing, setEditing] = useState(false);
  const { record, manual, titles } = useCourseRecord();
  const { graded, ...s } = recordStanding(prior, record, credits);
  const termCount = (checkins ?? []).filter((c) => c.grades?.length || c.passed?.length || c.passedAll).length;
  return { s, dept, prior, graded, termCount, editing, setEditing, req, batch, credits, own, record, manual, titles };
}

/** CGPA so far and progress towards the degree, from the term check-ins and what came before রুটিন. */
export function ProgressSection() {
  const { s, prior, termCount, editing, setEditing, req, batch, credits, own } = useStanding();
  const [settingCredits, setSettingCredits] = useState(false);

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
          {credits ? ` of ${credits}` : ''}
          {s.remaining !== undefined && s.remaining > 0 ? ` · ${s.remaining} to go` : ''}
        </dd>
        {req.minCgpa !== undefined && (
          <>
            <dt>To graduate</dt>
            <dd>CGPA {req.minCgpa.toFixed(2)} or more</dd>
          </>
        )}
      </dl>
      <p className="small muted wrap-safe">
        {own
          ? `${own} credits, as you set for your batch. `
          : req.forBatch
            ? <>
                {req.credits} credits, from the {batch?.name} curriculum
                {req.source && (
                  <>
                    {' ('}
                    <a className="text-[var(--accent)] underline" href={req.source} target="_blank" rel="noopener noreferrer">
                      source
                    </a>
                    {')'}
                  </>
                )}
                .{' '}
              </>
            : req.credits
              ? `${req.credits} credits, from the programme’s current curriculum. Your batch may need a different number. `
              : 'UIU hasn’t published the total credits for this programme. '}
        <button type="button" className="inline-flex min-h-[var(--tap)] items-center align-middle text-[var(--accent)] underline" onClick={() => setSettingCredits((v) => !v)}>
          {own ? 'Change' : 'Set your batch’s credits'}
        </button>
      </p>
      {settingCredits && <OwnCreditsForm own={own} onDone={() => setSettingCredits(false)} />}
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
      {!credits && <p className="small muted">Your programme doesn't publish its total credits, so set your batch's number to see progress.</p>}
      {termCount > 0 && (
        <p className="small muted">A course you retake counts once for each attempt here, so check your official result sheet for the final figure.</p>
      )}
      <a href="#/degree" className="btn btn-primary self-start">
        Degree audit and next-term plan
      </a>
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

function OwnCreditsForm({ own, onDone }: { own?: number; onDone: () => void }) {
  const data = useData();
  const [value, setValue] = useState(own ? String(own) : '');
  const n = Number(value);
  const ok = value.trim() !== '' && Number.isFinite(n) && n >= 30 && n <= 250;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) void setSetting(data.db, OWN_CREDITS, n).then(onDone);
      }}
    >
      <Field label="Credits your degree needs" hint="From your batch's curriculum document.">
        {(id) => <input id={id} className="input num max-w-32" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />}
      </Field>
      <button type="submit" className="btn btn-primary" disabled={!ok}>
        Save
      </button>
      {own !== undefined && (
        <button type="button" className="btn btn-ghost" onClick={() => void setSetting(data.db, OWN_CREDITS, null).then(onDone)}>
          Use the published figure
        </button>
      )}
    </form>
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
