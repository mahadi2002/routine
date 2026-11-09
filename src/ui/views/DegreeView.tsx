import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, CircleCheck, CircleDashed, CircleHelp, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CURRENT_TRIMESTER_CODE, setSetting } from '../../db/repo';
import { calendarIdFor, codeKey, curriculumCourses, type CatalogCourse, type Department } from '../../engine/catalog';
import { formatTime, WEEKDAY_SHORT } from '../../engine/dates';
import { sectionClashes, type OfferedSection } from '../../engine/routines';
import { offeredFor } from '../../sync/routines';
import requirementsFile from '../../../data/uiu/requirements.json';
import { getClient, useAccount } from '../account';
import { Field } from '../components';
import {
  degreeAudit,
  graduationChecklist,
  loadProblem,
  mergeRecord,
  nextTermOptions,
  retakeGains,
  standingAlerts,
  type AuditState,
  type CourseRecord,
  type RecordEntry,
} from '../../engine/degree';
import { GRADES, type Letter } from '../../engine/grades';
import { intakeName, maxTerm, shiftTrimester } from '../../engine/profile';
import { termWord, useProgrammeCourses } from '../catalogHooks';
import type { TermCheckin } from '../checkin';
import { useData } from '../data';
import { Icon } from '../icons';
import { useSite } from '../site';
import type { GroupRule } from '../../engine/degree';
import { useStanding } from '../progress';
import { ViewHeader } from './shared';

/** Settings keys: the student's own marks on the audit, and the courses picked for next term. */
export const COURSE_RECORD = 'courseRecord';
export const NEXT_PLAN = 'nextTermPlan';

const STATE_LABEL: Record<AuditState, string> = { passed: 'Passed', in_progress: 'This term', failed: 'Failed', todo: 'To do' };
const DONE = 'done';

/** Grades from term check-ins (with the course code and term they belong to), and the student's own marks. */
function useCourseRecord(): { record: CourseRecord; manual: CourseRecord; titles: Map<string, string> } {
  const data = useData();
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
      return ((s.value as TermCheckin).grades ?? []).flatMap((g) => {
        const c = byId.get(g.courseId);
        return c ? [{ code: c.code, letter: g.letter, credits: g.credits, term }] : [];
      });
    });
    return { record: mergeRecord(entries, loaded.manual), manual: loaded.manual, titles: new Map(loaded.courses.map((c) => [codeKey(c.code), c.title])) };
  }, [loaded]);
}

/**
 * Your degree (update 7): standing warnings, the degree audit, next term's plan, retakes and the graduation checklist.
 * Everything here stays with the student's own (encrypted) data.
 */
export default function DegreeView() {
  const data = useData();
  const { s, dept, graded, req, credits, batch } = useStanding();
  const file = useProgrammeCourses(data.profile?.departmentId);
  const courses = useMemo(() => curriculumCourses(file, data.profile?.curriculumId), [file, data.profile?.curriculumId]);
  const { record, manual, titles } = useCourseRecord();
  const inProgress = useMemo(() => new Set(data.courses.map((c) => codeKey(c.code))), [data.courses]);
  // What each group needs where its name doesn't say, from the curriculum's published rules.
  const rules = (requirementsFile as unknown as Record<string, Record<string, Record<string, GroupRule>>>)[data.profile?.departmentId ?? '']?.[data.profile?.curriculumId ?? ''];
  const audit = useMemo(() => degreeAudit(courses, record, inProgress, rules), [courses, record, inProgress, rules]);
  const word = termWord(dept);
  const level = dept?.level ?? 'undergraduate';
  const alerts = standingAlerts({
    cgpa: s.cgpa,
    earned: s.earned,
    level,
    termsUsed: data.profile?.termNumber,
    maxTerms: maxTerm(dept),
    remainingCredits: s.remaining,
    termWord: word,
  });

  const setManual = (c: CatalogCourse, value: string) => {
    const next = { ...manual };
    if (value === '') delete next[codeKey(c.code)];
    else next[codeKey(c.code)] = { code: c.code, credits: c.credits, letter: value === DONE ? undefined : (value as Letter) };
    void setSetting(data.db, COURSE_RECORD, next);
  };

  if (!data.profile || !dept) return <ViewHeader title="Your degree" sub="Set up your profile first." />;
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Your degree" sub={`${dept.program ?? dept.name}${batch ? ` · ${batch.name}` : ''}`} />
      {alerts.length > 0 && (
        <section aria-label="Warnings" className="flex flex-col gap-2">
          {alerts.map((a) => (
            <div key={a.title} role={a.tone === 'danger' ? 'alert' : undefined} className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
              <p className="font-semibold">
                <Icon icon={TriangleAlert} className="mr-1 inline align-[-3px]" /> {a.title}
              </p>
              <p>{a.text}</p>
            </div>
          ))}
        </section>
      )}
      <section className="card pad flex flex-col gap-2" aria-labelledby="dg-standing">
        <h2 id="dg-standing" className="h2">
          Where you stand
        </h2>
        <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3">
        {credits ? <DegreeRing earned={s.earned} total={credits} /> : null}
        <dl className="glance min-w-0 flex-1 basis-[12rem]">
          <dt>CGPA</dt>
          <dd className="num font-semibold">{s.cgpa !== undefined ? s.cgpa.toFixed(2) : 'Not yet'}</dd>
          <dt>Credits earned</dt>
          <dd className="num">
            {s.earned}
            {credits ? ` of ${credits}` : ''}
          </dd>
          {/* Groups, not courses: a curriculum lists every elective on offer, so "0 of 230 courses" would mislead. */}
          <dt>Requirements done</dt>
          <dd className="num">
            {audit.groups.filter((g) => !g.choice && g.complete).length} of {audit.groups.filter((g) => !g.choice).length}
          </dd>
        </dl>
        </div>
        <p className="small muted wrap-safe">
          Grades come from your end-of-{word} check-ins. Mark courses you finished before রুটিন in the list below. Your record and plan stay in your encrypted data.
        </p>
      </section>

      {!courses.length ? (
        <p className="card pad muted wrap-safe">There’s no course list for your curriculum batch yet, so the audit and planner aren’t available.</p>
      ) : (
        <>
          {s.earned - audit.earned >= 6 && (
            // Credits from a CGPA entered by hand come without a course list, so the planner can't tell which courses those were.
            <p role="note" className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
              Your {s.earned} credits count in the ring, but only {audit.earned} are from courses marked passed here. Mark past courses to see what’s left, or the planner will
              suggest them again.
              <button type="button" className="btn mt-2 flex" onClick={() => document.getElementById('dg-audit')?.scrollIntoView()}>
                Mark past courses
              </button>
            </p>
          )}
          <Audit audit={audit} manual={manual} onMark={setManual} />
          <Planner courses={courses} record={record} inProgress={inProgress} level={level} onProbation={s.cgpa !== undefined && s.cgpa < 2} word={word} dept={dept} />
        </>
      )}
      {/* Titles from the curriculum too: courses marked done on this page aren't among the student's own courses. */}
      <Retakes record={record} titles={new Map([...courses.map((c) => [codeKey(c.code), c.title] as const), ...titles])} cgpa={s.cgpa} graded={graded} />
      <section className="card pad flex flex-col gap-2" aria-labelledby="dg-grad">
        <h2 id="dg-grad" className="h2">
          Graduation checklist
        </h2>
        <ul className="flex flex-col gap-2">
          {graduationChecklist({ audit, earned: s.earned, degreeCredits: credits, cgpa: s.cgpa, minCgpa: req.minCgpa ?? 2 }).map((c) => (
            <li key={c.label} className="flex min-w-0 items-start gap-2">
              <Icon icon={c.done === null ? CircleHelp : c.done ? CircleCheck : CircleDashed} className="mt-0.5 shrink-0" />
              <span className="min-w-0">
                <span className="font-semibold">{c.label}</span>
                <span className="sr-only">{c.done === null ? ' (check with UIU)' : c.done ? ' (done)' : ' (not yet)'}</span>
                <span className="small muted block wrap-safe">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Share of the degree earned, as a ring. */
function DegreeRing({ earned, total }: { earned: number; total: number }) {
  const pct = Math.min(100, Math.round((earned / total) * 100));
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0" role="img" aria-label={`${pct}% of your degree credits earned`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle className="ring-track" cx="50" cy="50" r={r} fill="none" strokeWidth="11" />
        <circle className="ring-value" cx="50" cy="50" r={r} fill="none" strokeWidth="11" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
      </svg>
      <span aria-hidden="true" className="num absolute inset-0 grid place-items-center text-2xl font-bold">
        {pct}%
      </span>
    </div>
  );
}

/** "(F) Core Courses (65 credits) – Hardware (11 credits)" reads as "Hardware". */
function shortGroupName(name: string): string {
  const tail = name.split(/\s[–-]\s/).pop()!;
  return tail.replace(/^\([A-Z]\)\s*/, '').replace(/\s*\([^()]*\bcredits?\)\s*$/i, '').trim() || name;
}

/** How far through a requirement the student is, or null where a bar would mean nothing (open choices, optional). */
function groupPct(g: ReturnType<typeof degreeAudit>['groups'][number]): number | null {
  if (g.choice || g.requiredCourses === 0) return null;
  if (g.complete) return 100;
  if (g.required) return Math.min(100, (g.earned / g.required) * 100);
  const need = g.requiredCourses ?? g.rows.length;
  return need ? Math.min(100, (g.rows.filter((r) => r.state === 'passed').length / need) * 100) : null;
}

function Audit({ audit, manual, onMark }: { audit: ReturnType<typeof degreeAudit>; manual: CourseRecord; onMark: (c: CatalogCourse, v: string) => void }) {
  const finished = audit.groups.filter((g) => g.complete);
  const left = audit.groups.filter((g) => !g.complete);
  return (
    <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="dg-audit">
      <h2 id="dg-audit" className="h2">
        Degree audit
      </h2>
      <p className="small muted">For each requirement: what you’ve passed, what you’re taking now, and what’s left.</p>
      {left.map((g) => (
        <AuditGroupRow key={g.name} g={g} manual={manual} onMark={onMark} />
      ))}
      {finished.length > 0 && (
        <details className="min-w-0 border-t border-[var(--rule)] pt-2">
          <summary className="flex min-h-[var(--tap)] cursor-pointer items-center gap-2 font-semibold">
            <Icon icon={CircleCheck} /> {finished.length} {finished.length === 1 ? 'requirement' : 'requirements'} finished
          </summary>
          {finished.map((g) => (
            <AuditGroupRow key={g.name} g={g} manual={manual} onMark={onMark} />
          ))}
        </details>
      )}
    </section>
  );
}

/** One requirement group; its courses are only put on the page once it's opened (a curriculum has 100+). */
/** "12 of 18 credits", "1 of 2 courses", "Optional", "Choose from 14 courses" or "Complete". */
function groupProgress(g: ReturnType<typeof degreeAudit>['groups'][number]): string {
  const passed = g.rows.filter((r) => r.state === 'passed').length;
  if (g.choice) return passed ? `Choose from ${g.rows.length} courses · ${passed} passed` : `Choose from ${g.rows.length} courses; check your curriculum for how many`;
  if (g.requiredCourses === 0) return passed ? `Optional · ${passed} passed` : 'Optional';
  if (g.complete) return 'Complete';
  if (g.required !== undefined) return `${g.earned} of ${g.required} credits`;
  return `${passed} of ${g.requiredCourses ?? g.rows.length} ${(g.requiredCourses ?? g.rows.length) === 1 ? 'course' : 'courses'}`;
}

function AuditGroupRow({ g, manual, onMark }: { g: ReturnType<typeof degreeAudit>['groups'][number]; manual: CourseRecord; onMark: (c: CatalogCourse, v: string) => void }) {
  const [open, setOpen] = useState(false);
  const pct = groupPct(g);
  return (
    <details className="group min-w-0 border-t border-[var(--rule)] pt-2" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="disclosure min-h-[var(--tap)] cursor-pointer list-none">
        <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
          <span className="font-semibold wrap-safe">
            <Icon icon={ChevronRight} size={16} className="mr-1 inline align-[-2px] transition-transform group-open:rotate-90" />
            <span className="sr-only">{g.name}: </span>
            <span aria-hidden="true">{shortGroupName(g.name)}</span>
          </span>
          <span className="small muted">
            {groupProgress(g)}
            {g.inProgress ? ` · ${g.inProgress} this term` : ''}
          </span>
        </span>
        {pct !== null && (
          <span className="meter mt-1 mb-1.5 block" aria-hidden="true">
            <i style={{ width: `${pct}%` }} />
          </span>
        )}
      </summary>
      {open && (
        <ul className="flex flex-col">
          {g.rows.map(({ course, state, letter }) => {
            const own = manual[codeKey(course.code)];
            return (
              <li key={course.code} className="flex min-w-0 flex-wrap items-center gap-2 py-1">
                <span className="min-w-0 flex-1 basis-48 wrap-safe">
                  <span className="font-semibold">{course.code}</span> {course.title}
                  <span className="small muted">
                    {' '}
                    · {course.credits ?? '?'} cr · {STATE_LABEL[state]}
                    {letter && !own ? ` (${letter})` : ''}
                  </span>
                </span>
                {state !== 'in_progress' && (
                  <select
                    className="input w-auto"
                    aria-label={`Your result for ${course.code}`}
                    value={own ? (own.letter ?? DONE) : ''}
                    onChange={(e) => onMark(course, e.target.value)}
                  >
                    <option value="">{letter ? `From check-in (${letter})` : 'Not done'}</option>
                    <option value={DONE}>Done (no grade)</option>
                    {GRADES.map((x) => (
                      <option key={x.letter} value={x.letter}>
                        {x.letter}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

function Planner({
  courses,
  record,
  inProgress,
  level,
  onProbation,
  word,
  dept,
}: {
  dept: Department;
  courses: readonly CatalogCourse[];
  record: CourseRecord;
  inProgress: ReadonlySet<string>;
  level: 'undergraduate' | 'graduate';
  onProbation: boolean;
  word: string;
}) {
  const data = useData();
  const stored = useLiveQuery(async () => ((await data.db.settings.get(NEXT_PLAN))?.value as string[] | undefined) ?? [], [data.db]);
  // Ticks show at once; the saved plan catches up a moment later.
  const [local, setLocal] = useState<string[] | null>(null);
  const saved = local ?? stored ?? [];
  const [onlyReady, setOnlyReady] = useState(true);
  const options = useMemo(() => nextTermOptions(courses, record, inProgress), [courses, record, inProgress]);
  const picked = options.filter((o) => saved.includes(o.course.code));
  const total = picked.reduce((n, o) => n + (o.course.credits ?? 0), 0);
  const problem = picked.length ? loadProblem(total, level, onProbation) : null;
  const shown = options.filter((o) => !onlyReady || (!o.missing.length && !o.note) || saved.includes(o.course.code));
  const toggle = (code: string) => {
    const next = saved.includes(code) ? saved.filter((c) => c !== code) : [...saved, code];
    setLocal(next);
    void setSetting(data.db, NEXT_PLAN, next);
  };

  return (
    <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="dg-plan">
      <h2 id="dg-plan" className="h2">
        Plan next {word}
      </h2>
      <p className="small muted wrap-safe">
        Courses you haven’t passed, with their prerequisites. Courses you’re taking now count as done. Take this to advising: the offered sections decide the rest.
      </p>
      <label className="flex min-h-[var(--tap)] items-center gap-2">
        <input type="checkbox" className="h-5 w-5" checked={onlyReady} onChange={(e) => setOnlyReady(e.target.checked)} />
        Only courses you can take now
      </label>
      <p className="font-semibold" role="status">
        {picked.length ? `${picked.length} ${picked.length === 1 ? 'course' : 'courses'}, ${total} credits` : 'Nothing picked yet'}
      </p>
      {problem && <p className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">{problem}</p>}
      <SectionFinderSwitch dept={dept} codes={picked.map((o) => o.course.code)} word={word} />
      <ul className="flex flex-col" aria-label="Courses for next term">
        {shown.map((o) => {
          const on = saved.includes(o.course.code);
          return (
            <li key={o.course.code} className="border-t border-[var(--rule)] first:border-t-0">
              <label className="flex min-h-[var(--tap)] min-w-0 items-start gap-2 py-1">
                <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={on} onChange={() => toggle(o.course.code)} />
                <span className="min-w-0 wrap-safe">
                  <span className="font-semibold">{o.course.code}</span> {o.course.title}
                  <span className="small muted">
                    {' '}
                    · {o.course.credits ?? '?'} cr{o.retake ? ' · retake' : ''}
                  </span>
                  {o.missing.length > 0 && <span className="small block text-[var(--danger)]">Needs {o.missing.join(', ')} first</span>}
                  {o.note && <span className="small muted block">Also: {o.note}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Retakes({ record, titles, cgpa, graded }: { record: CourseRecord; titles: Map<string, string>; cgpa?: number; graded: number }) {
  const [target, setTarget] = useState<Letter>('B+');
  if (cgpa === undefined) return null;
  const gains = retakeGains(
    Object.entries(record).map(([k, e]) => ({ ...e, title: titles.get(k) })),
    cgpa,
    graded,
    target,
  ).slice(0, 5);
  return (
    <section className="card pad flex min-w-0 flex-col gap-2" aria-labelledby="dg-retake">
      <h2 id="dg-retake" className="h2">
        Retakes that help most
      </h2>
      <label className="flex flex-wrap items-center gap-2">
        If you got
        <select className="input w-auto" value={target} onChange={(e) => setTarget(e.target.value as Letter)}>
          {GRADES.filter((g) => g.points >= 2).map((g) => (
            <option key={g.letter} value={g.letter}>
              {g.letter}
            </option>
          ))}
        </select>
        in a retake:
      </label>
      {gains.length ? (
        <ul className="flex flex-col gap-1" aria-label="Retake options">
          {gains.map((g) => (
            <li key={g.code} className="wrap-safe">
              <span className="font-semibold">{g.code}</span> {g.title} ({g.from}): CGPA {cgpa.toFixed(2)} → <span className="font-semibold">{g.cgpa.toFixed(2)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">No graded course would go up with that grade.</p>
      )}
      <p className="small muted">This assumes the new grade replaces the old one. UIU’s pages don’t say exactly how a retake counts, so check with your department. A retake is registered and paid for like any course.</p>
    </section>
  );
}

/** The next term's code: the next trimester, or for semester programmes (B.Pharm) the next Spring or Fall. */
function nextTerm(semester: boolean): string {
  const next = shiftTrimester(CURRENT_TRIMESTER_CODE, 1);
  return semester && next.endsWith('2') ? shiftTrimester(CURRENT_TRIMESTER_CODE, 2) : next;
}

/**
 * The planner's section finder: the offered sections of the picked courses for next term (once staff enter the
 * department's list), one chosen per course, with clashes named. Choices are kept with the student's (encrypted, synced)
 * data, like the rest of the plan.
 */
/** Offered sections can be switched off by the super admin (staff console › Site › Feature switches). */
function SectionFinderSwitch(props: { dept: Department; codes: string[]; word: string }) {
  return useSite().features.offered_sections ? <SectionFinder {...props} /> : null;
}

function SectionFinder({ dept, codes, word }: { dept: Department; codes: string[]; word: string }) {
  const account = useAccount();
  const data = useData();
  const code = nextTerm(dept.calendar === 'pharmacy');
  const trimesterId = calendarIdFor(dept, code);
  const [offered, setOffered] = useState<OfferedSection[] | null>(null);
  const settingKey = `sections:${trimesterId}`;
  const saved = useLiveQuery(async () => ((await data.db.settings.get(settingKey))?.value as Record<string, string> | undefined) ?? null, [data.db, settingKey]);
  const chosen = saved ?? {};
  // Picks an older version kept in this browser only (unencrypted) move into the student's data, once.
  useEffect(() => {
    if (saved !== null) return;
    const legacy = `routine-sections-${trimesterId}`;
    try {
      const old = localStorage.getItem(legacy);
      if (old) void setSetting(data.db, settingKey, JSON.parse(old) as Record<string, string>).then(() => localStorage.removeItem(legacy));
    } catch {
      // Unreadable: nothing to move.
    }
  }, [saved, trimesterId, settingKey, data.db]);
  const key = codes.join('|');
  useEffect(() => {
    if (!account.configured || !account.user || !codes.length) return setOffered(null);
    let live = true;
    void getClient()
      .then((c) => offeredFor(c, trimesterId, codes))
      .then((r) => live && setOffered(r), () => live && setOffered(null));
    return () => {
      live = false;
    };
    // codes is compared through key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.configured, account.user, trimesterId, key]);
  if (!offered) return null;
  if (!offered.length)
    return <p className="small muted wrap-safe">Sections for {intakeName(code)} appear here once the department’s offered-course list is out.</p>;
  const pick = (c: string, sec: string) => {
    void setSetting(data.db, settingKey, { ...chosen, [c]: sec });
  };
  const selected = codes.flatMap((c) => offered.filter((o) => o.code === c && o.section === chosen[c]));
  const clashes = sectionClashes(selected);
  const times = (o: OfferedSection) => o.sessions.map((x) => `${x.days.map((d) => WEEKDAY_SHORT[d]).join('+')} ${formatTime(x.start)}–${formatTime(x.end)}${x.room ? ` (${x.room})` : ''}`).join(', ');
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-[var(--border)] p-3" role="group" aria-labelledby="sections-h">
      <p id="sections-h" className="font-semibold">
        Sections offered in {intakeName(code)}
      </p>
      {codes.map((c) => {
        const opts = offered.filter((o) => o.code === c);
        return (
          <Field key={c} label={c}>
            {(id) =>
              opts.length ? (
                <select id={id} className="input" value={chosen[c] ?? ''} onChange={(e) => pick(c, e.target.value)}>
                  <option value="">Choose a section</option>
                  {opts.map((o) => (
                    <option key={o.section} value={o.section}>
                      {o.section}: {times(o)}
                      {o.teacher ? ` · ${o.teacher}` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <p id={id} className="small muted">
                  Not in the offered list for this {word}.
                </p>
              )
            }
          </Field>
        );
      })}
      {clashes.map((m) => (
        <p key={m} role="alert" className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">
          {m}
        </p>
      ))}
      {selected.length > 1 && !clashes.length && <p className="small">These sections don’t clash.</p>}
    </div>
  );
}
