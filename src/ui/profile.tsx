import { Lock } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { CATALOG, CURRENT_TRIMESTER_CODE, nowIso, saveProfile } from '../db/repo';
import { allDepartments, findDepartment } from '../engine/catalog';
import { normalizeStudentId, recentTrimesters, trimesterLabel, validateProfile, type Profile, type ProfileErrors } from '../engine/profile';
import { useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';

const DEPARTMENT_IDS = new Set(allDepartments(CATALOG).map((d) => d.id));
/** Admission trimesters offered: the current one and the 8 years before it. */
const ADMISSION_CODES = recentTrimesters(CURRENT_TRIMESTER_CODE, 27);

function Labelled({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const msg = `${id}-msg`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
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

/** Name, department, student ID and admission trimester. Used for first-run setup and in Settings. */
export function ProfileForm({ submitLabel, onSaved, footer }: { submitLabel: string; onSaved?: () => void; footer?: ReactNode }) {
  const data = useData();
  const toast = useToast();
  const p = data.profile;
  const [name, setName] = useState(p?.name ?? '');
  const [departmentId, setDepartmentId] = useState(p?.departmentId ?? '');
  const [studentId, setStudentId] = useState(p?.studentId ?? '');
  const [admitted, setAdmitted] = useState(p?.admitted ?? '');
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateProfile({ name, departmentId, studentId, admitted }, DEPARTMENT_IDS);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    const profile: Profile = { name: name.trim(), departmentId, studentId: normalizeStudentId(studentId), admitted, avatarPath: p?.avatarPath, updatedAt: nowIso() };
    const { calendarFound } = await saveProfile(data.db, profile);
    setSaving(false);
    const dept = findDepartment(CATALOG, departmentId);
    toast(calendarFound ? 'Profile saved' : `Profile saved. The ${dept?.name ?? 'department'} calendar isn't in রুটিন yet, so the undergraduate calendar is used.`);
    onSaved?.();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate aria-label="Profile">
      <Labelled label="Name" error={errors.name}>
        {(id, d) => (
          <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} aria-invalid={!!errors.name} aria-describedby={d} />
        )}
      </Labelled>
      <Labelled label="Department" error={errors.departmentId}>
        {(id, d) => (
          <select id={id} className="input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-invalid={!!errors.departmentId} aria-describedby={d}>
            <option value="">Choose…</option>
            {CATALOG.schools.map((s) => (
              <optgroup key={s.id} label={s.name}>
                {s.departments.map((dep) => (
                  <option key={dep.id} value={dep.id}>
                    {dep.name}
                    {dep.program ? ` (${dep.program})` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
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
            className="input"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!!errors.studentId}
            aria-describedby={d}
          />
        )}
      </Labelled>
      <Labelled label="Admitted in" error={errors.admitted}>
        {(id, d) => (
          <select id={id} className="input" value={admitted} onChange={(e) => setAdmitted(e.target.value)} aria-invalid={!!errors.admitted} aria-describedby={d}>
            <option value="">Choose…</option>
            {ADMISSION_CODES.map((c) => (
              <option key={c} value={c}>
                {trimesterLabel(c)} ({c})
              </option>
            ))}
          </select>
        )}
      </Labelled>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {submitLabel}
        </button>
        {footer}
      </div>
    </form>
  );
}

/** Shown once, before the app, until the profile is filled in. */
export function ProfileSetup() {
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8">
      <header className="flex flex-col gap-2">
        <h1 className="h1">Set up your profile</h1>
        <p className="muted wrap-safe">Your department decides which academic calendar রুটিন uses and which courses it suggests when you add one.</p>
      </header>
      <section className="card pad">
        <ProfileForm submitLabel="Continue" />
      </section>
      <p className="small muted text-center">
        <a href="#/privacy" className="underline">
          How your data is used
        </a>
      </p>
    </main>
  );
}
