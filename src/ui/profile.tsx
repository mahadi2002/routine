import { markWhatsNewSeen } from './whatsNew';
import { ArrowLeft, ArrowRight, Lock } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CATALOG, CURRENT_TRIMESTER_CODE, DEFAULT_TRIMESTER_ID, latestCalendar, nowIso, saveProfile } from '../db/repo';
import { allDepartments, calendarIdFor, curriculumForIntake, findDepartment, intakeForEmail, programmeForEmail, termPlan, type Department } from '../engine/catalog';
import { formatRange } from '../engine/dates';
import { ordinal, termGlance, type TermGlance } from '../engine/encourage';
import { greetName, intakeForTerm, intakeName, intakeOptions, maxTerm, normalizeStudentId, startedBeforeBatch, termsSince, validateProfile, type Profile, type ProfileErrors } from '../engine/profile';
import { useAccount } from './account';
import { termWord, useProgrammeCourses } from './catalogHooks';
import { useToast } from './components';
import { useData } from './data';
import { Icon, Logo } from './icons';
import { useTheme } from './theme';
import { THEME_ICON, THEME_LABEL } from './themeToggle';

const DEPARTMENT_IDS = new Set(allDepartments(CATALOG).map((d) => d.id));
const curriculaOf = (dept: Department | undefined) => new Set((dept?.curricula ?? []).map((c) => c.id));

function Labelled({ label, error, hint, optional, children }: { label: string; error?: string; hint?: ReactNode; optional?: boolean; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const msg = `${id}-msg`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
        {optional && <span className="font-normal"> (optional)</span>}
      </label>
      {children(id, error || hint ? msg : undefined)}
      {error ? (
        <p id={msg} className="small mt-1 font-semibold text-[var(--danger)]">
          {error}
        </p>
      ) : (
        hint && (
          <p id={msg} className="small muted mt-1">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

type Draft = Pick<Profile, 'name' | 'greetingName' | 'departmentId' | 'curriculumId' | 'termNumber' | 'studentId' | 'intake'>;

/** The batch a student address gives, with what it decides; nothing when this programme doesn't offer that batch. */
function batchFromEmail(dept: Department, email: string) {
  const intake = intakeForEmail(CATALOG, email);
  const semester = dept.calendar === 'pharmacy';
  if (!intake || !intakeOptions(CURRENT_TRIMESTER_CODE, semester, maxTerm(dept)).includes(intake)) return undefined;
  return { intake, termNumber: termsSince(intake, CURRENT_TRIMESTER_CODE, semester), curriculumId: curriculumForIntake(dept, intake, CURRENT_TRIMESTER_CODE) ?? dept.curricula[0]?.id };
}

function useDraft(p: Profile | null | undefined, email?: string, saved?: Draft) {
  // A UIU student address names the programme (@bscse.uiu.ac.bd → BSCSE) and the batch, which picks the curriculum and
  // the current term. A domain two programmes share (@mba: MBA and EMBA) is left for the student to choose.
  const found = !p && email ? programmeForEmail(CATALOG, email) : undefined;
  const fromEmail = found && !found.shared ? findDepartment(CATALOG, found.id) : undefined;
  const batch = fromEmail && email ? batchFromEmail(fromEmail, email) : undefined;
  return useState<Draft>(() => saved ?? {
    name: p?.name ?? '',
    greetingName: p?.greetingName ?? '',
    departmentId: p?.departmentId ?? fromEmail?.id ?? '',
    intake: p?.intake ?? batch?.intake,
    curriculumId: p?.curriculumId ?? batch?.curriculumId ?? fromEmail?.curricula[0]?.id,
    termNumber: p?.termNumber ?? batch?.termNumber,
    studentId: p?.studentId ?? '',
  });
}

/**
 * A username to start from: the part of a student address before the @ ("arahman241001@bscse…" → "arahman241001"),
 * cleaned to the username rules. The student can keep it or change it; empty when nothing usable is left.
 */
export function suggestUsername(email: string | undefined): string {
  const local = (email ?? '').split('@')[0]!.toLowerCase();
  const clean = local.replace(/[^a-z0-9._]/g, '').replace(/^[^a-z]+/, '').replace(/\.{2,}/g, '.').slice(0, 30).replace(/[._]+$/, '');
  return clean.length >= 3 ? clean : '';
}

/** Setup answers kept on this device until setup finishes, so a reload (or a phone closing the tab) doesn't lose them. */
interface SetupProgress {
  step: number;
  draft: Draft;
  username: string;
}
const SETUP_PROGRESS = (uid: string | undefined) => `routine-setup-progress-${uid ?? 'device'}`;
function readSetupProgress(uid: string | undefined): SetupProgress | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(SETUP_PROGRESS(uid)) ?? 'null') as SetupProgress | null;
    return v && typeof v.step === 'number' && v.draft && typeof v.draft.name === 'string' ? v : undefined;
  } catch {
    return undefined;
  }
}
function writeSetupProgress(uid: string | undefined, v: SetupProgress | null) {
  try {
    if (v) localStorage.setItem(SETUP_PROGRESS(uid), JSON.stringify(v));
    else localStorage.removeItem(SETUP_PROGRESS(uid));
  } catch {
    // Storage blocked: setup still works, it just starts again after a reload.
  }
}

/** Name, what to call you, and the private student ID. */
function YouFields({ draft, set, errors }: { draft: Draft; set: (p: Partial<Draft>) => void; errors: ProfileErrors }) {
  const first = greetName({ name: draft.name, greetingName: '' });
  return (
    <>
      <Labelled label="Full name" error={errors.name}>
        {(id, d) => (
          <input id={id} className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" maxLength={80} aria-invalid={!!errors.name} aria-describedby={d} />
        )}
      </Labelled>
      <Labelled label="What should we call you?" optional error={errors.greetingName} hint={first ? `Leave it empty and we'll say "${first}".` : undefined}>
        {(id, d) => (
          <input
            id={id}
            className="input"
            value={draft.greetingName ?? ''}
            onChange={(e) => set({ greetingName: e.target.value })}
            placeholder={first || 'A nickname or your first name'}
            autoComplete="nickname"
            maxLength={40}
            aria-invalid={!!errors.greetingName}
            aria-describedby={d}
          />
        )}
      </Labelled>
      <Labelled
        label="Student ID"
        error={errors.studentId}
        hint={
          <>
            <Icon icon={Lock} size={14} className="mr-1 inline align-[-2px]" />
            Private. Only you can see it; it is never shared or put in exports.
          </>
        }
      >
        {(id, d) => (
          <input
            id={id}
            className="input num"
            value={draft.studentId}
            onChange={(e) => set({ studentId: e.target.value })}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!!errors.studentId}
            aria-describedby={d}
          />
        )}
      </Labelled>
    </>
  );
}

/** Programme, curriculum batch and the current trimester (or semester) number. */
function ProgrammeFields({ draft, set, errors }: { draft: Draft; set: (p: Partial<Draft>) => void; errors: ProfileErrors }) {
  const dept = findDepartment(CATALOG, draft.departmentId);
  const word = termWord(dept);
  // Hidden batches (no course list, or not an intake batch) aren't offered, unless it's the one already chosen.
  const choices = (dept?.curricula ?? []).filter((c) => !c.hidden || c.id === draft.curriculumId);
  return (
    <>
      <Labelled label="Programme" error={errors.departmentId}>
        {(id, d) => (
          <select
            id={id}
            className="input"
            value={draft.departmentId}
            onChange={(e) => {
              const next = findDepartment(CATALOG, e.target.value);
              // A programme's current batch is listed first.
              set({ departmentId: e.target.value, curriculumId: next?.curricula[0]?.id });
            }}
            aria-invalid={!!errors.departmentId}
            aria-describedby={d}
          >
            <option value="">Choose…</option>
            {(['undergraduate', 'graduate'] as const).flatMap((level) =>
              CATALOG.schools
                .filter((s) => s.departments.some((dep) => dep.level === level))
                .map((s) => (
                  <optgroup key={`${level}-${s.id}`} label={`${level === 'undergraduate' ? 'Undergraduate' : 'Graduate'} · ${s.name}`}>
                    {s.departments
                      .filter((dep) => dep.level === level)
                      .map((dep) => (
                        <option key={dep.id} value={dep.id}>
                          {dep.name}
                          {dep.program ? ` (${dep.program})` : ''}
                        </option>
                      ))}
                  </optgroup>
                )),
            )}
          </select>
        )}
      </Labelled>
      {dept && <IntakeField dept={dept} draft={draft} set={set} />}
      {dept && choices.length === 1 && (
        <p className="small muted">
          Curriculum: <span className="font-semibold text-[var(--text)]">{choices[0]!.name}</span>, the only one published for this programme.
        </p>
      )}
      {dept && choices.length > 1 && (
        <Labelled label="Curriculum" error={errors.curriculumId} hint="The batch you were admitted under decides your course list. If unsure, keep the first one.">
          {(id, d) => (
            <select id={id} className="input" value={draft.curriculumId ?? ''} onChange={(e) => set({ curriculumId: e.target.value })} aria-invalid={!!errors.curriculumId} aria-describedby={d}>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Labelled>
      )}
      {dept && (
        <Labelled label={`Which ${word} are you in now?`} error={errors.termNumber} hint={`1 if this is your first ${word}.`}>
          {(id, d) => (
            <input
              id={id}
              className="input num max-w-[8rem]"
              type="number"
              inputMode="numeric"
              min={1}
              max={maxTerm(dept)}
              value={draft.termNumber ?? ''}
              onChange={(e) => set({ termNumber: e.target.value === '' ? undefined : Number(e.target.value) })}
              aria-invalid={!!errors.termNumber}
              aria-describedby={d}
            />
          )}
        </Labelled>
      )}
    </>
  );
}

/** The trimester (or B.Pharm semester) the student joined: it fills in the curriculum and the current term. */
function IntakeField({ dept, draft, set }: { dept: Department; draft: Draft; set: (p: Partial<Draft>) => void }) {
  const semester = dept.calendar === 'pharmacy';
  const options = intakeOptions(CURRENT_TRIMESTER_CODE, semester, maxTerm(dept));
  return (
    <Labelled label="Intake batch" optional hint={`The ${termWord(dept)} you joined UIU in. It picks your curriculum and current ${termWord(dept)}; you can change them below.`}>
      {(id, d) => (
        <select
          id={id}
          className="input"
          value={draft.intake ?? ''}
          aria-describedby={d}
          onChange={(e) => {
            const intake = e.target.value || undefined;
            if (!intake) return set({ intake });
            set({ intake, termNumber: termsSince(intake, CURRENT_TRIMESTER_CODE, semester), curriculumId: curriculumForIntake(dept, intake, CURRENT_TRIMESTER_CODE) ?? dept.curricula[0]?.id });
          }}
        >
          <option value="">Choose…</option>
          {options.map((c) => (
            <option key={c} value={c}>
              {intakeName(c)} ({c})
            </option>
          ))}
        </select>
      )}
    </Labelled>
  );
}

/** The username, for a signed-in account that hasn't finished setup. */
function UsernameField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Labelled label="Username" error={error} hint="We suggested one from your email; keep it or change it. You can sign in with it instead of your email.">
      {(id, d) => (
        <input
          id={id}
          className="input"
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          aria-invalid={!!error}
          aria-describedby={d}
        />
      )}
    </Labelled>
  );
}

function toProfile(draft: Draft, old: Profile | null | undefined): Profile {
  return {
    name: draft.name.trim(),
    greetingName: draft.greetingName?.trim() || undefined,
    departmentId: draft.departmentId,
    curriculumId: draft.curriculumId,
    termNumber: draft.termNumber,
    intake: draft.intake,
    studentId: normalizeStudentId(draft.studentId),
    avatarPath: old?.avatarPath,
    updatedAt: nowIso(),
  };
}

/**
 * A student further along than the curriculum batch is old (a 3rd-trimester student and a batch that
 * began last trimester) probably follows an older curriculum, so the suggestions may not be theirs.
 */
export function OlderIntakeNote({ termNumber, curriculumId, dept }: { termNumber?: number; curriculumId?: string; dept: Department }) {
  const batch = dept.curricula.find((c) => c.id === curriculumId) ?? dept.curricula[0];
  if (!termNumber || !batch || dept.calendar === 'pharmacy' || !startedBeforeBatch(CURRENT_TRIMESTER_CODE, termNumber, batch.name)) return null;
  return (
    <p className="small mt-1 rounded-[var(--radius)] bg-[var(--warn-bg)] px-3 py-2 text-[var(--warn-text)]">
      You started before the curriculum for {batch.name} began, so your course list may be an older one. Check these against your own.
    </p>
  );
}

/** Every profile field in one form, for Settings. */
export function ProfileForm({ submitLabel, onSaved }: { submitLabel: string; onSaved?: () => void }) {
  const data = useData();
  const toast = useToast();
  const [draft, setDraft] = useDraft(data.profile);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateProfile(draft, DEPARTMENT_IDS, curriculaOf(findDepartment(CATALOG, draft.departmentId)), maxTerm(findDepartment(CATALOG, draft.departmentId)));
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    const { calendarFound } = await saveProfile(data.db, toProfile(draft, data.profile));
    setSaving(false);
    toast(calendarFound ? 'Profile saved' : "Profile saved. Your programme's calendar isn't in রুটিন yet, so the undergraduate calendar is used for now.");
    onSaved?.();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate aria-label="Profile">
      <YouFields draft={draft} set={set} errors={errors} />
      <ProgrammeFields draft={draft} set={set} errors={errors} />
      <div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

const STEPS = ['About you', 'Your programme', 'Your term at a glance'] as const;

/** First run: three short steps before the app. Nothing is saved until the last one. */
export function Onboarding() {
  const data = useData();
  const toast = useToast();
  const account = useAccount();
  // A signed-in account that hasn't finished setup on the server also picks a username here.
  const serverSetup = !!account.user && account.profile !== undefined && !account.profile.setupComplete;
  const uid = account.user?.id;
  const [saved] = useState(() => readSetupProgress(uid));
  const [username, setUsername] = useState(account.profile?.username || saved?.username || suggestUsername(account.user?.email));
  const [usernameError, setUsernameError] = useState<string | undefined>();
  const [step, setStep] = useState(saved ? Math.min(Math.max(saved.step, 0), 2) : 0);
  const [draft, setDraft] = useDraft(data.profile, account.user?.email, saved?.draft);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const dept = findDepartment(CATALOG, draft.departmentId);

  // The answers so far stay on this device until setup finishes: a reload, or a phone closing the tab, picks up here.
  useEffect(() => {
    if (!saving) writeSetupProgress(uid, { step, draft, username });
  }, [uid, step, draft, username, saving]);

  // Each step's heading takes focus, so screen readers announce where the student is.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  async function next(e: FormEvent) {
    e.preventDefault();
    const all = validateProfile(draft, DEPARTMENT_IDS, curriculaOf(dept), maxTerm(dept));
    const mine: (keyof ProfileErrors)[] = step === 0 ? ['name', 'greetingName', 'studentId'] : ['departmentId', 'curriculumId', 'termNumber'];
    const found = step < 2 ? Object.fromEntries(Object.entries(all).filter(([k]) => mine.includes(k as keyof ProfileErrors))) : all;
    setErrors(found);
    if (Object.keys(found).length) {
      // Back to the step with the problem (only possible from the last step).
      if (step === 2) setStep(found.name || found.greetingName || found.studentId ? 0 : 1);
      return;
    }
    if (step === 0 && serverSetup) {
      const problem = await account.checkUsername(username).catch((err: unknown) => (err instanceof Error ? err.message : String(err)));
      setUsernameError(problem ?? undefined);
      if (problem) return;
    }
    if (step < 2) {
      setStep(step + 1);
      return;
    }
    setSaving(true);
    if (serverSetup) {
      try {
        const semester = dept?.calendar === 'pharmacy';
        await account.setUsername(username);
        await account.completeSetup(draft.departmentId, draft.intake ?? intakeForTerm(CURRENT_TRIMESTER_CODE, draft.termNumber ?? 1, semester));
      } catch (err) {
        setSaving(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (/username/i.test(msg)) {
          setUsernameError(msg);
          setStep(0);
        } else toast(/failed to fetch|network/i.test(msg) ? 'Couldn’t reach the server. Check your connection and try again.' : msg);
        return;
      }
    }
    const { calendarFound } = await saveProfile(data.db, toProfile(draft, data.profile));
    writeSetupProgress(uid, null);
    // A new student starts up to date: What's new shows only what comes after today.
    if (!data.profile) await markWhatsNewSeen(data.db);
    if (!calendarFound) toast("Your programme's calendar isn't in রুটিন yet, so the undergraduate calendar is used for now.");
  }

  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[34rem] min-w-0 flex-col gap-[var(--space)] py-[max(1.5rem,6vh)]">
      <div className="flex items-center gap-2">
        <Logo />
        <span className="text-xl font-bold" lang="bn">
          রুটিন
        </span>
        <ol className="ml-auto flex items-center gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <li key={s} className={`step-dot ${i <= step ? 'is-done' : ''}`} aria-current={i === step ? 'step' : undefined}>
              <span className="sr-only">{s}</span>
            </li>
          ))}
        </ol>
      </div>
      <form onSubmit={next} noValidate className="flex flex-col gap-[var(--space)]" aria-labelledby="ob-h">
        <header className="flex flex-col gap-1">
          <h1 id="ob-h" ref={heading} tabIndex={-1} className="h1 outline-none">
            {step === 0 ? 'Welcome. Let’s set up your term.' : step === 1 ? 'Your programme' : `${greetName(draft)}, here’s your term`}
          </h1>
          <p className="muted wrap-safe">
            {step === 0
              ? account.user
                ? 'This takes a minute. Your answers are saved to your account when you finish.'
                : 'This takes a minute. Everything stays on this device unless you sign in to sync.'
              : step === 1
                ? 'Your programme decides which academic calendar রুটিন follows and which courses it suggests.'
                : 'Holidays, exam weeks and make-up days are already applied to your classes. When UIU changes the calendar, you’ll be told what changed.'}
          </p>
        </header>
        <div key={step} className="step-body card pad flex flex-col gap-4">
          {step === 0 && <YouFields draft={draft} set={set} errors={errors} />}
          {step === 0 && serverSetup && <UsernameField value={username} onChange={setUsername} error={usernameError} />}
          {step === 1 && <ProgrammeFields draft={draft} set={set} errors={errors} />}
          {step === 2 && dept && <GlanceStep draft={draft} dept={dept} />}
        </div>
        <div className="flex items-center gap-2">
          {step > 0 && (
            <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>
              <Icon icon={ArrowLeft} /> Back
            </button>
          )}
          <button type="submit" className="btn btn-primary ml-auto" disabled={saving}>
            {step < 2 ? 'Continue' : 'Start my term'} <Icon icon={ArrowRight} />
          </button>
        </div>
      </form>
      <p className="small muted text-center">
        <a href="#/privacy" className="underline">
          How your data is used
        </a>{' '}
        · Unofficial · not affiliated with any university
      </p>
    </main>
  );
}

/** The term in a few facts, the courses the curriculum suggests for it, and the theme. */
function GlanceStep({ draft, dept }: { draft: Draft; dept: Department }) {
  const data = useData();
  const [glance, setGlance] = useState<TermGlance | null>(null);
  const [theme, setTheme] = useTheme();
  const file = useProgrammeCourses(dept.id);
  const word = termWord(dept);
  const plan = termPlan(file, draft.curriculumId, draft.termNumber ?? 0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const v = (await latestCalendar(data.db, calendarIdFor(dept, CURRENT_TRIMESTER_CODE))) ?? (await latestCalendar(data.db, DEFAULT_TRIMESTER_ID));
      if (live && v) setGlance(termGlance(v));
    })();
    return () => {
      live = false;
    };
  }, [data.db, dept]);

  return (
    <>
      {glance && (
        <section aria-labelledby="glance-h" className="flex flex-col gap-2">
          <h2 id="glance-h" className="h2">
            {dept.calendar === 'pharmacy' ? 'This semester' : 'This trimester'}
          </h2>
          <dl className="glance">
            <dt>Classes</dt>
            <dd>
              <time>{formatRange(glance.classesStart, glance.classesEnd)}</time> · {glance.weeks} weeks
            </dd>
            {glance.mid && (
              <>
                <dt className="exam">Mid-terms</dt>
                <dd>
                  <time>{formatRange(glance.mid.start, glance.mid.end)}</time>
                </dd>
              </>
            )}
            {glance.final && (
              <>
                <dt className="exam">Finals</dt>
                <dd>
                  <time>{formatRange(glance.final.start, glance.final.end)}</time>
                </dd>
              </>
            )}
            <dt>Days off</dt>
            <dd>
              {glance.holidays} holiday{glance.holidays === 1 ? '' : 's'}
              {glance.makeupDays ? ` · ${glance.makeupDays} make-up day${glance.makeupDays === 1 ? '' : 's'}` : ''}
            </dd>
          </dl>
        </section>
      )}
      {plan.length > 0 && (
        <section aria-labelledby="plan-h" className="flex flex-col gap-1 border-t border-[var(--rule)] pt-4">
          <h2 id="plan-h" className="h2">
            Usually in your {ordinal(draft.termNumber!)} {word}
          </h2>
          <p className="small muted">From your curriculum. You'll add the ones you're taking, with their times, from Today.</p>
          <OlderIntakeNote termNumber={draft.termNumber} curriculumId={draft.curriculumId} dept={dept} />
          <ul className="mt-1 flex flex-col">
            {plan.map((c, i) => (
              <li key={`${c.code ?? c.title}-${i}`} className="flex min-w-0 items-baseline gap-3 border-b border-[var(--rule)] py-1.5 last:border-b-0">
                <span className="num w-[5.5rem] shrink-0 font-semibold">{c.code ?? ''}</span>
                <span className="wrap-safe min-w-0">{c.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <fieldset className="flex flex-col gap-2 border-t border-[var(--rule)] pt-4">
        <legend className="sr-only">Your page</legend>
        <p aria-hidden="true" className="h2">
          Your page
        </p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
          {(['light', 'dark', 'system'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={theme === t}
              className={`btn h-auto min-w-0 flex-col gap-1 px-1 py-2 text-center whitespace-normal ${theme === t ? 'btn-primary' : ''}`}
              onClick={() => setTheme(t)}
            >
              <Icon icon={THEME_ICON[t]} /> {THEME_LABEL[t]}
            </button>
          ))}
        </div>
        <p className="small muted">You can change this any time from the top bar.</p>
      </fieldset>
    </>
  );
}
