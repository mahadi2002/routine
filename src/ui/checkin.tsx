import { useLiveQuery } from 'dexie-react-hooks';
import { CircleCheck, GraduationCap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { setSetting } from '../db/repo';
import { curriculumCourses, findCatalogCourse } from '../engine/catalog';
import { todayInDhaka } from '../engine/dates';
import { onTimeStreak, timingOf } from '../engine/encourage';
import { earnedCredits, gpa, GRADES, passedAll, type Letter } from '../engine/grades';
import { greetName } from '../engine/profile';
import { useProgrammeCourses } from './catalogHooks';
import { Dialog } from './components';
import { useData } from './data';
import { Icon } from './icons';

/** What the student said about a finished term. Synced with their other settings. */
export interface TermCheckin {
  passedAll: boolean;
  grades?: { courseId: string; credits: number; letter: Letter }[];
  /** "I passed everything": the term's courses, passed without grades given. They count as earned credits. */
  passed?: { courseId: string; credits: number }[];
  at: string;
}

const key = (trimesterId: string) => `termCheckin:${trimesterId}`;

/** The term's courses with their credits: from the curriculum where listed, else the usual 3 (theory) or 1 (lab). */
export function useTermCourseCredits() {
  const data = useData();
  const file = useProgrammeCourses(data.profile?.departmentId);
  const catalog = useMemo(() => curriculumCourses(file, data.profile?.curriculumId), [file, data.profile?.curriculumId]);
  return useMemo(
    () => data.courses.map((c) => ({ courseId: c.id, code: c.code, credits: findCatalogCourse(catalog, c.code)?.credits ?? (c.kind === 'lab' ? 1 : 3) })),
    [data.courses, catalog],
  );
}

/** The last exam day of the term (the final exam window's end), or the last class day without one. */
function termOverOn(rules: readonly { type: string; exam?: string; start: string; end?: string }[], classesEnd: string): string {
  const final = rules.find((r) => r.type === 'EXAM_WINDOW' && r.exam === 'FINAL');
  return final ? (final.end ?? final.start) : classesEnd;
}

/**
 * After the last exam: "How did the term go?" A tap for "I passed everything", or grades for a GPA. Either way
 * ends in a summary of the term, and congratulations when nothing was failed.
 */
export function TermCheckinCard() {
  const data = useData();
  const id = data.calendar.trimesterId;
  const saved = useLiveQuery(async () => (await data.db.settings.get(key(id)))?.value as TermCheckin | undefined, [data.db, id]);
  const [open, setOpen] = useState<'grades' | 'summary' | null>(null);
  const termCourses = useTermCourseCredits();
  const over = data.today > termOverOn(data.calendar.rules as never, data.calendar.classesEnd);
  if (!over || !data.courses.length) return null;

  if (saved) {
    return (
      <section className="card pad flex min-w-0 flex-wrap items-center gap-3" aria-labelledby="term-done-h">
        <Icon icon={saved.passedAll ? CircleCheck : GraduationCap} size={22} className="text-[var(--accent)]" />
        <div className="min-w-0 flex-1 basis-60">
          <h2 id="term-done-h" className="font-semibold">
            {data.trimesterName} is done
          </h2>
          <p className="small muted">{saved.passedAll ? 'Nothing failed. Well done.' : 'Every term teaches something. The next one starts fresh.'}</p>
        </div>
        <button type="button" className="btn" onClick={() => setOpen('summary')}>
          See your term
        </button>
        {open === 'summary' && <TermSummary checkin={saved} onClose={() => setOpen(null)} />}
      </section>
    );
  }

  const done = (c: TermCheckin) => {
    void setSetting(data.db, key(id), c);
    setOpen('summary');
  };
  return (
    <section className="card pad flex min-w-0 flex-col gap-3" aria-labelledby="checkin-h">
      <div>
        <h2 id="checkin-h" className="h2">
          How did {data.trimesterName} go?
        </h2>
        <p className="small muted">Finals are over. Tell রুটিন how it went, for your term summary.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => done({ passedAll: true, passed: termCourses.map(({ courseId, credits }) => ({ courseId, credits })), at: new Date().toISOString() })}>
          I passed everything
        </button>
        <button type="button" className="btn" onClick={() => setOpen('grades')}>
          Enter my grades
        </button>
      </div>
      {open === 'grades' && <GradesDialog onClose={() => setOpen(null)} onSave={done} />}
    </section>
  );
}

function GradesDialog({ onClose, onSave }: { onClose: () => void; onSave: (c: TermCheckin) => void }) {
  const data = useData();
  const termCourses = useTermCourseCredits();
  const [rows, setRows] = useState(() => termCourses.map((c) => ({ ...c, letter: '' as Letter | '' })));
  const filled = rows.filter((r): r is typeof r & { letter: Letter } => r.letter !== '');
  const term = gpa(filled);
  // "Nothing failed" only when every course has a grade; a partly filled term can't promise that.
  const complete = filled.length === rows.length;
  return (
    <Dialog
      title="Your grades"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn btn-primary"
          disabled={!filled.length}
          onClick={() => onSave({ passedAll: complete && passedAll(filled), grades: filled.map(({ courseId, credits, letter }) => ({ courseId, credits, letter })), at: new Date().toISOString() })}
        >
          Save
        </button>
      }
    >
      <div aria-hidden="true" className="small grid grid-cols-[1fr_5rem_6rem] gap-2 font-semibold text-[var(--muted)]">
        <span>Course</span>
        <span>Credits</span>
        <span>Grade</span>
      </div>
      <ul className="flex flex-col">
        {rows.map((r, i) => (
          <li key={r.courseId} className="grid min-w-0 grid-cols-[1fr_5rem_6rem] items-center gap-2 border-t border-[var(--rule)] py-2">
            <span className="min-w-0">
              <span className="num block font-semibold">{r.code}</span>
              <span className="small muted block truncate-safe">{data.courseById.get(r.courseId)?.title}</span>
            </span>
            <label className="small muted">
              <span className="sr-only">Credits for {r.code}</span>
              <input
                className="input num"
                type="number"
                inputMode="decimal"
                min={0}
                max={6}
                step={0.5}
                value={r.credits}
                onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, credits: Number(e.target.value) } : x)))}
              />
            </label>
            <label>
              <span className="sr-only">Grade for {r.code}</span>
              <select className="input" value={r.letter} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, letter: e.target.value as Letter | '' } : x)))}>
                <option value="">Grade</option>
                {GRADES.map((g) => (
                  <option key={g.letter} value={g.letter}>
                    {g.letter}
                  </option>
                ))}
              </select>
            </label>
          </li>
        ))}
      </ul>
      <p className="small muted" aria-live="polite">
        {term !== undefined
          ? `Term GPA${complete ? '' : ' so far'}: ${term.toFixed(2)} from ${filled.reduce((n, r) => n + r.credits, 0)} graded credits.`
          : 'Pick a grade for each course you have one for.'}
      </p>
    </Dialog>
  );
}

/** The term in numbers, and congratulations when nothing was failed. */
function TermSummary({ checkin, onClose }: { checkin: TermCheckin; onClose: () => void }) {
  const data = useData();
  const name = data.profile ? greetName(data.profile) : '';
  const finished = [
    ...data.tasks.filter((t) => t.done && t.doneAt).map((t) => ({ due: t.due, doneOn: todayInDhaka(new Date(t.doneAt!)) })),
    ...data.assessments.filter((a) => a.done && a.doneAt).map((a) => ({ due: a.date, doneOn: todayInDhaka(new Date(a.doneAt!)) })),
    ...[...data.taskLogs.values()].filter((l) => l.done && l.doneAt).map((l) => ({ due: l.date, doneOn: todayInDhaka(new Date(l.doneAt!)) })),
  ];
  const onTime = finished.filter((c) => timingOf(c.due, c.doneOn) !== 'late').length;
  const term = checkin.grades ? gpa(checkin.grades) : undefined;
  return (
    <Dialog
      title={`${data.trimesterName} in review`}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      {checkin.passedAll && (
        <div className="flex items-start gap-3">
          {/* The one drawn moment of the term: a tick in ink beside "nothing failed". */}
          <svg className="ink-tick congrats-tick mt-1 shrink-0" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 12.5l5 5L20 6.5" />
          </svg>
          <p className="h2 wrap-safe">
            Congratulations{name ? `, ${name}` : ''}! You finished {data.trimesterName} with nothing failed. Take a breath; you earned it.
          </p>
        </div>
      )}
      <dl className="glance">
        <dt>Courses</dt>
        <dd>{data.courses.length}</dd>
        {term !== undefined && (
          <>
            <dt>Term GPA</dt>
            <dd className="num">
              {term.toFixed(2)} · {earnedCredits(checkin.grades!)} graded credits passed
            </dd>
          </>
        )}
        {/* Only counts that have something in them: a summary, not a scorecard. */}
        {finished.length > 0 && (
          <>
            <dt>Work finished</dt>
            <dd>
              {finished.length} · {onTime} on time
            </dd>
          </>
        )}
        {onTimeStreak(finished) > 1 && (
          <>
            <dt>Latest run</dt>
            <dd>{onTimeStreak(finished)} on time in a row</dd>
          </>
        )}
      </dl>
    </Dialog>
  );
}
