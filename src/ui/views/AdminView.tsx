import { CircleCheck, CreditCard, ExternalLink, FileText, Landmark, type LucideIcon, Paperclip, Pencil, Plus, Send, Undo2 } from 'lucide-react';
import { Icon } from '../icons';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { validateVersion } from '../../engine/calendar';
import { describeRule, diffCalendars, weekdayClassCounts } from '../../engine/calendarDiff';
import { formatDate, formatRange, isISODate, WEEK, WEEKDAY_SHORT } from '../../engine/dates';
import type { CalendarRule, CalendarVersion, OfficialEvent, RemovalRuleType, Weekday } from '../../engine/types';
import { attachPdf, createDraft, deleteDraft, listAudit, listTeam, listVersions, pdfUrl, removeStaff, setStaff, updateVersion, type AuditEntry, type StaffMember } from '../../sync/calendarAdmin';
import { CURRENT_TRIMESTER_CODE } from '../../db/repo';
import { assignableScopes, CALENDAR_SERIES, ROLE_LABEL, scopeLabel, type StaffScope } from '../../engine/staff';
import type { CalendarRow } from '../../sync/calendars';
import { getClient, useAccount } from '../account';
import { Dialog, Field, useToast } from '../components';
import { ViewHeader } from './shared';

type Content = CalendarRow['content'];

const STATUS: Record<CalendarRow['status'], { label: string; icon: LucideIcon }> = {
  draft: { label: 'Draft', icon: Pencil },
  submitted: { label: 'Waiting for approval', icon: Send },
  published: { label: 'Published', icon: CircleCheck },
  rejected: { label: 'Rejected', icon: Undo2 },
};
function StatusLabel({ status }: { status: CalendarRow['status'] }) {
  return (
    <>
      <Icon icon={STATUS[status].icon} size={16} className="mr-1 inline align-[-3px]" />
      {STATUS[status].label}
    </>
  );
}
const newRuleId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

function asVersion(content: Content, version: number, trimesterId: string): CalendarVersion {
  return { id: 'preview', trimesterId, version, publishedAt: '', ...content };
}

export default function AdminView() {
  const account = useAccount();
  const staff = account.staff!;
  const [client, setClient] = useState<SupabaseClient | null>(null);
  useEffect(() => {
    void getClient().then(setClient);
  }, []);

  // Series this person works on: every series for the super admin, their assigned ones otherwise.
  const series = CALENDAR_SERIES.filter((s) => staff.role === 'super_admin' || staff.scopes.some((sc) => sc.kind === 'calendar' && sc.scope === s.id));
  const subjects = staff.scopes.filter((s) => s.kind === 'subject').map((s) => s.scope);
  const tabs = [
    ...(series.length ? [{ id: 'calendars', label: 'Calendars' }] : []),
    ...(staff.role !== 'rep' ? [{ id: 'team', label: 'Team' }] : []),
    { id: 'audit', label: 'Audit log' },
  ] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>(tabs[0].id);
  const [seriesId, setSeriesId] = useState<string>(series[0]?.id ?? 'undergraduate');

  const areas = staff.role === 'super_admin' ? 'every area' : staff.scopes.map(scopeLabel).join(', ') || 'no areas yet';
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Staff" sub={`${ROLE_LABEL[staff.role]} · ${areas}`} />
      {!staff.mfaOk ? (
        client && <TwoFactorGate client={client} onVerified={account.refreshStaff} />
      ) : (
        <>
          <div role="tablist" aria-label="Staff sections" className="flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`btn ${tab === t.id ? 'btn-primary' : ''}`} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {subjects.length > 0 && (
            <p className="small muted">
              You verify section templates for {subjects.join(', ')} courses. Open a course in Courses to verify or fix its section.
            </p>
          )}
          {tab === 'calendars' && client && (
            <>
              {series.length > 1 && (
                <div className="flex flex-wrap gap-1.5" aria-label="Calendar">
                  {series.map((s) => (
                    <button key={s.id} type="button" aria-pressed={seriesId === s.id} className={`btn ${seriesId === s.id ? 'btn-primary' : ''}`} onClick={() => setSeriesId(s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              <CalendarPanel
                key={seriesId}
                client={client}
                trimesterId={seriesId === 'undergraduate' ? `uiu-${CURRENT_TRIMESTER_CODE}` : `uiu-${CURRENT_TRIMESTER_CODE}-${seriesId}`}
                canPublish={account.can('calendar', seriesId, 'admin')}
              />
            </>
          )}
          {tab === 'team' && client && <TeamPanel client={client} />}
          {tab === 'audit' && client && <AuditLog client={client} />}
        </>
      )}
    </div>
  );
}

/** Staff powers need a second factor: set up an authenticator app once, then enter its code each sign-in. */
function TwoFactorGate({ client, onVerified }: { client: SupabaseClient; onVerified: () => void }) {
  const [step, setStep] = useState<{ mode: 'loading' } | { mode: 'verify'; factorId: string } | { mode: 'enroll'; factorId: string; qr: string; secret: string }>({ mode: 'loading' });
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data, error: e } = await client.auth.mfa.listFactors();
      if (e) return setError(e.message);
      const verified = data.totp.find((f) => f.status === 'verified');
      if (verified) return setStep({ mode: 'verify', factorId: verified.id });
      // Clear half-finished set-ups before starting a new one.
      for (const f of data.all.filter((f) => f.factor_type === 'totp' && f.status !== 'verified')) await client.auth.mfa.unenroll({ factorId: f.id });
      const enrolled = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'রুটিন staff' });
      if (enrolled.error) return setError(enrolled.error.message);
      setStep({ mode: 'enroll', factorId: enrolled.data.id, qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
  }, [client]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step.mode === 'loading') return;
    setBusy(true);
    setError(null);
    const { error: e2 } = await client.auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.replace(/\s/g, '') });
    setBusy(false);
    if (e2) return setError(/invalid/i.test(e2.message) ? 'That code is not right. Check the time on your phone and try the newest code.' : e2.message);
    onVerified();
  }

  return (
    <section aria-labelledby="mfa-h" className="card pad flex max-w-[34rem] min-w-0 flex-col gap-3">
      <h2 id="mfa-h" className="h2">
        {step.mode === 'enroll' ? 'Set up two-step sign-in' : 'Enter your sign-in code'}
      </h2>
      {step.mode === 'loading' && !error && <p className="muted">Loading…</p>}
      {step.mode === 'enroll' && (
        <>
          <p className="wrap-safe">
            Staff changes reach every student, so staff tools need a second step. Scan this code with an authenticator app (Google Authenticator, Microsoft Authenticator or similar), then enter the
            6-digit code it shows.
          </p>
          <img src={step.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-lg bg-white p-2" />
          <p className="small muted wrap-safe">
            Can't scan? Enter this key in the app instead: <code className="select-all">{step.secret}</code>
          </p>
        </>
      )}
      {step.mode === 'verify' && <p>Open your authenticator app and enter the current 6-digit code for রুটিন.</p>}
      {step.mode !== 'loading' && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-40">
            <Field label="6-digit code">
              {(id) => <input id={id} className="input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />}
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || code.replace(/\s/g, '').length !== 6}>
            {step.mode === 'enroll' ? 'Turn on' : 'Continue'}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
    </section>
  );
}

/** Drafts, review and publishing for one calendar series. */
function CalendarPanel({ client, trimesterId, canPublish }: { client: SupabaseClient; trimesterId: string; canPublish: boolean }) {
  const toast = useToast();
  const [rows, setRows] = useState<CalendarRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setRows(await listVersions(client, trimesterId));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client, trimesterId]);
  useEffect(() => void reload(), [reload]);

  const latestPublished = rows?.filter((r) => r.status === 'published').sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
  const current = rows?.find((r) => r.id === selected) ?? null;

  async function newDraft() {
    if (!latestPublished) return;
    try {
      const row = await createDraft(client, trimesterId, latestPublished.version, latestPublished.content, '');
      await reload();
      setSelected(row.id);
      toast(`New draft based on version ${latestPublished.version}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="font-semibold text-[var(--danger)]">
          {error}
        </p>
      )}
      <p className="small muted">
        {canPublish
          ? 'You can publish this calendar. Publishing sends every student on it the new version with a "what changed" notice.'
          : 'Draft and submit changes; an admin of this calendar reviews and publishes them.'}
      </p>
      <section aria-labelledby="adm-versions" className="card pad flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="adm-versions" className="h2">
            Versions
          </h2>
          <button type="button" className="btn btn-primary" onClick={() => void newDraft()} disabled={!latestPublished}>
            <Icon icon={Plus} /> New draft
          </button>
        </div>
        {!rows ? (
          <p className="muted" aria-busy="true">
            Loading…
          </p>
        ) : !latestPublished ? (
          <p className="muted">This calendar has no published version in রুটিন yet. The super admin adds the first version.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-pressed={r.id === selected}
                  onClick={() => setSelected(r.id === selected ? null : r.id)}
                  className={`btn w-full justify-between gap-2 text-left ${r.id === selected ? 'btn-primary' : ''}`}
                >
                  <span className="truncate-safe">
                    {r.status === 'published' ? `Version ${r.version}` : `Draft from v${r.based_on ?? '?'}`}
                    {r.note ? ` · ${r.note}` : ''}
                  </span>
                  <span className="small shrink-0">
                    <StatusLabel status={r.status} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {current && latestPublished && (
        <VersionEditor key={current.id} row={current} published={latestPublished} client={client} isAdmin={canPublish} onChanged={reload} onDeleted={() => setSelected(null)} />
      )}
    </>
  );
}

function VersionEditor({
  row,
  published,
  client,
  isAdmin,
  onChanged,
  onDeleted,
}: {
  row: CalendarRow;
  published: CalendarRow;
  client: SupabaseClient;
  isAdmin: boolean;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const readOnly = row.status === 'published';
  const [content, setContent] = useState<Content>(row.content);
  const [note, setNote] = useState(row.note ?? '');
  const [reviewNote, setReviewNote] = useState(row.review_note ?? '');
  const [editing, setEditing] = useState<{ kind: 'rule'; rule?: CalendarRule; type: CalendarRule['type'] } | { kind: 'event'; event?: OfficialEvent } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(content) !== JSON.stringify(row.content) || note !== (row.note ?? '');

  const problems = validateVersion(content);
  const preview = asVersion(content, (published.version ?? 0) + 1, row.trimester_id);
  const base = asVersion(published.content, published.version ?? 0, row.trimester_id);
  const changes = useMemo(() => diffCalendars(base, preview), [base, preview]);
  const counts = useMemo(() => (problems.length ? null : weekdayClassCounts(preview)), [preview, problems.length]);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
      toast(label);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => updateVersion(client, row.id, { content, note: note || null });
  const rules = [...content.rules].sort((a, b) => ruleDate(a).localeCompare(ruleDate(b)));

  return (
    <section aria-labelledby="adm-edit" className="card pad flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 id="adm-edit" className="h2 flex-1">
          {row.status === 'published' ? `Version ${row.version}` : `Draft based on version ${row.based_on}`}
        </h2>
        <span className="small">
          <StatusLabel status={row.status} />
        </span>
      </div>
      {row.review_note && row.status === 'rejected' && <p className="rounded-lg bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">Admin: {row.review_note}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Classes start">{(id) => <input id={id} type="date" className="input" disabled={readOnly} value={content.classesStart} onChange={(e) => setContent({ ...content, classesStart: e.target.value })} />}</Field>
        <Field label="Classes end">{(id) => <input id={id} type="date" className="input" disabled={readOnly} value={content.classesEnd} onChange={(e) => setContent({ ...content, classesEnd: e.target.value })} />}</Field>
      </div>

      <section aria-labelledby="adm-rules" className="flex min-w-0 flex-col gap-2">
        <h3 id="adm-rules" className="label">
          Rules ({content.rules.length})
        </h3>
        <ul className="flex flex-col gap-1.5">
          {rules.map((r) => (
            <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
              <span className="wrap-safe min-w-0 flex-1 basis-56">{describeRule(r)}</span>
              {!readOnly && (
                <>
                  <button type="button" className="btn" onClick={() => setEditing({ kind: 'rule', rule: r, type: r.type })}>
                    Edit
                  </button>
                  <button type="button" className="btn btn-danger" aria-label={`Remove ${describeRule(r)}`} onClick={() => setContent({ ...content, rules: content.rules.filter((x) => x.id !== r.id) })}>
                    Remove
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {!readOnly && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Add a rule">
            {(['HOLIDAY', 'EXAM_WINDOW', 'SUSPENSION', 'BREAK', 'MAKEUP_DAY', 'MOVE_COURSE'] as const).map((t) => (
              <button key={t} type="button" className="btn" onClick={() => setEditing({ kind: 'rule', type: t })}>
                <Icon icon={Plus} /> {RULE_LABEL[t]}
              </button>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="adm-events" className="flex min-w-0 flex-col gap-2">
        <h3 id="adm-events" className="label">
          Deadlines and notices ({content.events.length})
        </h3>
        <ul className="flex flex-col gap-1.5">
          {[...content.events]
            .sort((a, b) => a.start.localeCompare(b.start))
            .map((e) => (
              <li key={e.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                <span className="wrap-safe min-w-0 flex-1 basis-56">
                  <Icon icon={e.kind === 'PAYMENT' ? CreditCard : Landmark} size={16} className="mr-1 inline align-[-3px]" />
                  {e.title}, {formatRange(e.start, e.end)}
                </span>
                {!readOnly && (
                  <>
                    <button type="button" className="btn" onClick={() => setEditing({ kind: 'event', event: e })}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-danger" aria-label={`Remove ${e.title}`} onClick={() => setContent({ ...content, events: content.events.filter((x) => x.id !== e.id) })}>
                      Remove
                    </button>
                  </>
                )}
              </li>
            ))}
        </ul>
        {!readOnly && (
          <button type="button" className="btn self-start" onClick={() => setEditing({ kind: 'event' })}>
            <Icon icon={Plus} /> Deadline or notice
          </button>
        )}
      </section>

      <section aria-labelledby="adm-preview" className="flex min-w-0 flex-col gap-2 rounded-lg bg-[var(--surface-2)] p-3">
        <h3 id="adm-preview" className="h2">
          Preview
        </h3>
        {problems.length > 0 ? (
          <ul role="alert" className="list-inside list-disc text-[var(--danger)]">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : (
          <>
            <p className="small">Classes per weekday for a course meeting once a week on that day:</p>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {Object.entries(counts ?? {}).map(([d, n]) => (
                <div key={d} className="card p-2 text-center">
                  <span className="small muted block">{WEEKDAY_SHORT[d as Weekday]}</span>
                  <span className="h2 tabular-nums">{n}</span>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="small font-semibold">{row.status === 'published' ? 'Changes in this version:' : `Changes compared with published version ${published.version}:`}</p>
        {changes.length === 0 ? (
          <p className="small muted">No changes.</p>
        ) : (
          <ul className="small flex flex-col gap-0.5">
            {changes.map((c) => (
              <li key={`${c.what}-${c.id}`} className="wrap-safe">
                <span className="font-bold uppercase">{c.kind}</span> {c.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Field label="Change note (shown in the version list)">
        {(id) => <input id={id} className="input" value={note} disabled={readOnly} onChange={(e) => setNote(e.target.value)} placeholder="Revised calendar 03.11.26: Shab-e-Barat moved" maxLength={2000} />}
      </Field>

      <div className="flex flex-wrap items-center gap-2">
        {row.pdf_path ? (
          <a className="btn" href={pdfUrl(client, row.pdf_path)} target="_blank" rel="noopener noreferrer">
            <Icon icon={FileText} /> Official PDF <Icon icon={ExternalLink} size={16} />
          </a>
        ) : (
          <span className="small muted">No official PDF attached.</span>
        )}
        {!readOnly && (
          <>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Icon icon={Paperclip} /> {row.pdf_path ? 'Replace PDF' : 'Attach official PDF'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void act('PDF attached', () => attachPdf(client, row, f));
              }}
            />
          </>
        )}
      </div>

      {!readOnly && (
        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
          <button type="button" className="btn" disabled={busy || !dirty} onClick={() => void act('Draft saved', save)}>
            Save draft
          </button>
          {row.status !== 'submitted' && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || problems.length > 0}
              onClick={() => void act('Submitted for approval', async () => {
                if (dirty) await save();
                await updateVersion(client, row.id, { status: 'submitted' });
              })}
            >
              Submit for approval
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() => {
              if (!confirm('Delete this draft?')) return;
              void act('Draft deleted', async () => {
                await deleteDraft(client, row.id);
                onDeleted();
              });
            }}
          >
            Delete draft
          </button>
        </div>
      )}

      {isAdmin && !readOnly && (
        <div className="flex flex-col gap-2 rounded-lg border-2 border-[var(--accent)] p-3">
          <p className="font-semibold">Admin review</p>
          <Field label="Review note (optional)">{(id) => <input id={id} className="input" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} maxLength={2000} />}</Field>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || problems.length > 0}
              onClick={() => {
                if (!confirm(`Publish as version ${(published.version ?? 0) + 1}? Every student will get it.`)) return;
                void act('Published. Students will see the update notice.', async () => {
                  if (dirty) await save();
                  await updateVersion(client, row.id, { status: 'published', review_note: reviewNote || null });
                });
              }}
            >
              <Icon icon={CircleCheck} /> Approve and publish
            </button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void act('Sent back to the editor', () => updateVersion(client, row.id, { status: 'rejected', review_note: reviewNote || null }))}>
              Reject
            </button>
          </div>
        </div>
      )}

      {editing?.kind === 'rule' && (
        <RuleForm
          rule={editing.rule}
          type={editing.type}
          onClose={() => setEditing(null)}
          onSave={(r) => {
            setContent({ ...content, rules: [...content.rules.filter((x) => x.id !== r.id), r] });
            setEditing(null);
          }}
        />
      )}
      {editing?.kind === 'event' && (
        <EventForm
          event={editing.event}
          onClose={() => setEditing(null)}
          onSave={(ev) => {
            setContent({ ...content, events: [...content.events.filter((x) => x.id !== ev.id), ev] });
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}

const RULE_LABEL: Record<CalendarRule['type'], string> = {
  HOLIDAY: 'Holiday',
  EXAM_WINDOW: 'Exam window',
  SUSPENSION: 'Classes suspended',
  BREAK: 'Break',
  MAKEUP_DAY: 'Makeup day',
  MOVE_COURSE: 'Move one course',
};

function ruleDate(r: CalendarRule): string {
  return r.type === 'MAKEUP_DAY' ? r.date : r.type === 'MOVE_COURSE' ? r.from : r.start;
}

function RuleForm({ rule, type, onSave, onClose }: { rule?: CalendarRule; type: CalendarRule['type']; onSave: (r: CalendarRule) => void; onClose: () => void }) {
  const r = rule as Partial<Record<string, unknown>> | undefined;
  const [title, setTitle] = useState((r?.title as string) ?? '');
  const [start, setStart] = useState((r?.start as string) ?? (r?.date as string) ?? (r?.from as string) ?? '');
  const [end, setEnd] = useState((r?.end as string) ?? (r?.to as string) ?? '');
  const [tentative, setTentative] = useState(!!r?.tentative);
  const [exam, setExam] = useState<'MID' | 'FINAL'>((r?.exam as 'MID' | 'FINAL') ?? 'MID');
  const [weekday, setWeekday] = useState<Weekday>((r?.weekday as Weekday) ?? 'SAT');
  const [code, setCode] = useState((r?.courseCode as string) ?? '');
  const [section, setSection] = useState((r?.section as string) ?? '');
  const [note, setNote] = useState((r?.note as string) ?? '');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const id = rule?.id ?? newRuleId(type.toLowerCase().replace('_', '-'));
    const n = note.trim() || undefined;
    if (!isISODate(start)) return setError('Pick a date.');
    if (type === 'MAKEUP_DAY') return onSave({ id, type, date: start, weekday, title: title.trim() || `Regular ${WEEKDAY_SHORT[weekday]} class`, note: n });
    if (type === 'MOVE_COURSE') {
      if (!code.trim() || !isISODate(end)) return setError('Enter the course code and both dates.');
      return onSave({ id, type, courseCode: code.trim().toUpperCase(), section: section.trim().toUpperCase() || undefined, from: start, to: end, title: title.trim() || undefined, note: n });
    }
    if (!title.trim()) return setError('Give it a title.');
    if (end && (!isISODate(end) || end < start)) return setError('The end date must be on or after the start.');
    onSave({
      id,
      type: type as RemovalRuleType,
      title: title.trim(),
      start,
      end: end && end !== start ? end : undefined,
      tentative: tentative || undefined,
      exam: type === 'EXAM_WINDOW' ? exam : undefined,
      note: n,
    });
  }

  return (
    <Dialog
      title={`${rule ? 'Edit' : 'Add'} ${RULE_LABEL[type].toLowerCase()}`}
      onClose={onClose}
      footer={
        <button type="submit" form="rule-form" className="btn btn-primary">
          Done
        </button>
      }
    >
      <form id="rule-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        {type !== 'MAKEUP_DAY' && type !== 'MOVE_COURSE' && (
          <>
            <Field label="Title">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === 'HOLIDAY' ? 'Victory Day' : 'Mid-term exams'} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From">{(id) => <input id={id} type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
              <Field label="To (optional)">{(id) => <input id={id} type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
            </div>
            {type === 'EXAM_WINDOW' && (
              <Field label="Exam">
                {(id) => (
                  <select id={id} className="input" value={exam} onChange={(e) => setExam(e.target.value as 'MID' | 'FINAL')}>
                    <option value="MID">Mid-term</option>
                    <option value="FINAL">Final</option>
                  </select>
                )}
              </Field>
            )}
            <label className="flex min-h-[var(--tap)] items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={tentative} onChange={(e) => setTentative(e.target.checked)} /> Tentative (depends on the moon)
            </label>
          </>
        )}
        {type === 'MAKEUP_DAY' && (
          <>
            <Field label="Date of the makeup day">{(id) => <input id={id} type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
            <Field label="Runs the schedule of">
              {(id) => (
                <select id={id} className="input" value={weekday} onChange={(e) => setWeekday(e.target.value as Weekday)}>
                  {WEEK.map((d) => (
                    <option key={d} value={d}>
                      {WEEKDAY_SHORT[d]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Title (optional)">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Regular Saturday class (online)" />}</Field>
          </>
        )}
        {type === 'MOVE_COURSE' && (
          <>
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <Field label="Course code">{(id) => <input id={id} className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="CSE 1111" />}</Field>
              <Field label="Section">{(id) => <input id={id} className="input" value={section} onChange={(e) => setSection(e.target.value)} placeholder="All" />}</Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Class on">{(id) => <input id={id} type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
              <Field label="Moves to">{(id) => <input id={id} type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
            </div>
          </>
        )}
        <Field label="Note (optional)">{(id) => <input id={id} className="input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        {start && <p className="small muted">{formatDate(start, { weekday: true, year: true })}</p>}
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function EventForm({ event, onSave, onClose }: { event?: OfficialEvent; onSave: (e: OfficialEvent) => void; onClose: () => void }) {
  const [kind, setKind] = useState<OfficialEvent['kind']>(event?.kind ?? 'ACADEMIC');
  const [title, setTitle] = useState(event?.title ?? '');
  const [start, setStart] = useState(event?.start ?? '');
  const [end, setEnd] = useState(event?.end ?? '');
  const [note, setNote] = useState(event?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !isISODate(start)) return setError('Enter a title and a date.');
    if (end && (!isISODate(end) || end < start)) return setError('The end date must be on or after the start.');
    onSave({ id: event?.id ?? newRuleId('e'), kind, title: title.trim(), start, end: end && end !== start ? end : undefined, note: note.trim() || undefined });
  }
  return (
    <Dialog
      title={event ? 'Edit deadline or notice' : 'Add deadline or notice'}
      onClose={onClose}
      footer={
        <button type="submit" form="event-admin-form" className="btn btn-primary">
          Done
        </button>
      }
    >
      <form id="event-admin-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field label="Kind">
          {(id) => (
            <select id={id} className="input" value={kind} onChange={(e) => setKind(e.target.value as OfficialEvent['kind'])}>
              <option value="ACADEMIC">Academic deadline or notice</option>
              <option value="PAYMENT">Payment deadline</option>
            </select>
          )}
        </Field>
        <Field label="Title">{(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">{(id) => <input id={id} type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
          <Field label="Until (optional)">{(id) => <input id={id} type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
        </div>
        <Field label="Note (optional)">{(id) => <input id={id} className="input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        {error && (
          <p role="alert" className="font-semibold text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function AuditLog({ client }: { client: SupabaseClient }) {
  const [log, setLog] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    void listAudit(client).then(setLog, () => setLog([]));
  }, [client]);
  const label = (a: AuditEntry) =>
    ({ 'draft.created': 'created a draft', 'draft.edited': 'edited a draft', 'draft.deleted': 'deleted a draft', 'status.submitted': 'submitted for approval', 'status.published': 'published', 'status.rejected': 'rejected', 'status.draft': 'reopened a draft', 'role.set': 'changed a role', 'staff.set': 'appointed or changed a staff member', 'staff.removed': 'removed a staff member' })[a.action] ?? a.action;
  return (
    <section aria-labelledby="adm-audit" className="card pad flex min-w-0 flex-col gap-2">
      <h2 id="adm-audit" className="h2">
        Audit log
      </h2>
      {!log ? (
        <p className="muted">Loading…</p>
      ) : log.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <ol className="small flex flex-col gap-1">
          {log.map((a) => (
            <li key={a.id} className="wrap-safe">
              <span className="muted tabular-nums">{new Date(a.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' })}</span> · {a.actor ? `${a.actor.slice(0, 8)}…` : 'system'} {label(a)}
              {typeof a.details.version === 'number' ? ` (v${a.details.version})` : ''}
              {typeof a.details.role !== 'undefined' ? ` → ${String(a.details.role ?? 'student')}` : ''}
              {a.scope ? ` · ${a.scope}` : ''}
              {typeof a.details.note === 'string' && a.details.note ? `: ${a.details.note}` : ''}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Appoint, change and remove staff. The super admin manages everyone; an admin manages reps in their own areas. */
function TeamPanel({ client }: { client: SupabaseClient }) {
  const account = useAccount();
  const toast = useToast();
  const staff = account.staff!;
  const isOwner = staff.role === 'super_admin';
  const own = assignableScopes(staff);
  const [team, setTeam] = useState<StaffMember[] | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'rep'>('rep');
  const [calendars, setCalendars] = useState<string[]>([]);
  const [subjects, setSubjects] = useState('');
  const [until, setUntil] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => void listTeam(client).then(setTeam, (e: unknown) => setError(e instanceof Error ? e.message : String(e))), [client]);
  useEffect(load, [load]);

  const calendarChoices = CALENDAR_SERIES.filter((c) => own === 'any' || own.some((s) => s.kind === 'calendar' && s.scope === c.id));
  const subjectChoices = own === 'any' ? null : own.filter((s) => s.kind === 'subject').map((s) => s.scope);

  function edit(m: StaffMember) {
    setEmail(m.email);
    setRole(m.role === 'admin' ? 'admin' : 'rep');
    setCalendars(m.scopes.filter((s) => s.kind === 'calendar').map((s) => s.scope));
    setSubjects(m.scopes.filter((s) => s.kind === 'subject').map((s) => s.scope).join(', '));
    setUntil(m.expires_at ? m.expires_at.slice(0, 10) : '');
    setError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const subjectList = [...new Set(subjects.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))];
    const bad = subjectList.find((s) => !/^[A-Z]{2,6}$/.test(s));
    if (!email.trim()) return setError('Enter their email address.');
    if (bad) return setError(`"${bad}" is not a course-code prefix like CSE or PHY.`);
    const scopes: StaffScope[] = [...calendars.map((scope) => ({ kind: 'calendar' as const, scope })), ...subjectList.map((scope) => ({ kind: 'subject' as const, scope }))];
    if (!scopes.length) return setError('Choose at least one area.');
    try {
      // The end date covers the whole day in Dhaka.
      await setStaff(client, email.trim(), isOwner ? role : 'rep', scopes, until ? `${until}T23:59:59+06:00` : null);
      toast(`${email.trim()} is now ${isOwner && role === 'admin' ? 'an admin' : 'a rep'}. The change applies right away.`);
      setEmail('');
      setCalendars([]);
      setSubjects('');
      setUntil('');
      setError(null);
      load();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : String(e2));
    }
  }

  async function remove(m: StaffMember) {
    if (!confirm(`Remove ${m.email} from staff? Their staff tools stop working right away.`)) return;
    try {
      await removeStaff(client, m.user_id);
      toast(`${m.email} is no longer staff.`);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <section aria-labelledby="team-h" className="card pad flex min-w-0 flex-col gap-2">
        <h2 id="team-h" className="h2">
          {isOwner ? 'Team' : 'Your reps'}
        </h2>
        {!team ? (
          <p className="muted">Loading…</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {team.map((m) => (
              <li key={m.user_id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block font-semibold wrap-safe">
                    {m.email}
                    {m.is_you ? ' (you)' : ''}
                  </span>
                  <span className="small muted block wrap-safe">
                    {ROLE_LABEL[m.role]} · {m.role === 'super_admin' ? 'every area' : m.scopes.map(scopeLabel).join(', ')}
                    {m.expires_at ? ` · until ${formatDate(m.expires_at.slice(0, 10))}` : ''}
                  </span>
                </span>
                {!m.is_you && m.role !== 'super_admin' && (
                  <span className="flex gap-2">
                    <button type="button" className="btn" onClick={() => edit(m)}>
                      Change
                    </button>
                    <button type="button" className="btn btn-danger" onClick={() => void remove(m)}>
                      Remove
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="appoint-h" className="card pad flex min-w-0 flex-col gap-3">
        <h2 id="appoint-h" className="h2">
          {isOwner ? 'Appoint an admin or rep' : 'Appoint a rep'}
        </h2>
        <p className="small muted">They must have signed in to রুটিন once. Staff tools ask them to set up two-step sign-in.</p>
        <form onSubmit={save} className="flex flex-col gap-3" noValidate>
          <Field label="Email">{(id) => <input id={id} type="email" autoComplete="off" spellCheck={false} className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />}</Field>
          {isOwner && (
            <fieldset className="min-w-0">
              <legend className="label">Role</legend>
              <div className="grid grid-cols-2 gap-2">
                {(['admin', 'rep'] as const).map((r) => (
                  <button key={r} type="button" aria-pressed={role === r} className={`btn ${role === r ? 'btn-primary' : ''}`} onClick={() => setRole(r)}>
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </div>
              <p className="small muted mt-1">
                {role === 'admin' ? 'Admins publish calendars and appoint reps, only in the areas below.' : 'Reps draft calendar changes and verify section templates in the areas below.'}
              </p>
            </fieldset>
          )}
          {calendarChoices.length > 0 && (
            <fieldset className="min-w-0">
              <legend className="label">Calendars</legend>
              <div className="flex flex-wrap gap-1.5">
                {calendarChoices.map((c) => {
                  const on = calendars.includes(c.id);
                  return (
                    <button key={c.id} type="button" aria-pressed={on} className={`btn ${on ? 'btn-primary' : ''}`} onClick={() => setCalendars(on ? calendars.filter((x) => x !== c.id) : [...calendars, c.id])}>
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
          {subjectChoices === null ? (
            <Field label="Section templates for course codes" hint="Prefixes separated by commas, e.g. CSE, PHY. Leave empty for none.">
              {(id) => <input id={id} className="input" value={subjects} onChange={(e) => setSubjects(e.target.value)} placeholder="CSE, PHY" autoComplete="off" />}
            </Field>
          ) : (
            subjectChoices.length > 0 && (
              <fieldset className="min-w-0">
                <legend className="label">Section templates</legend>
                <div className="flex flex-wrap gap-1.5">
                  {subjectChoices.map((s) => {
                    const list = subjects.split(/[\s,]+/).filter(Boolean);
                    const on = list.includes(s);
                    return (
                      <button key={s} type="button" aria-pressed={on} className={`btn ${on ? 'btn-primary' : ''}`} onClick={() => setSubjects((on ? list.filter((x) => x !== s) : [...list, s]).join(', '))}>
                        {s}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )
          )}
          <Field label="Access ends (optional)" hint="For example the last day of the trimester.">
            {(id) => <input id={id} type="date" className="input" value={until} onChange={(e) => setUntil(e.target.value)} />}
          </Field>
          {error && (
            <p role="alert" className="font-semibold text-[var(--danger)]">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary self-start">
            Save
          </button>
        </form>
      </section>
    </>
  );
}
