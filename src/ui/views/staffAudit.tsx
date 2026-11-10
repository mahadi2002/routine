import type { SupabaseClient } from '@supabase/supabase-js';
import { Download } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ROLE_LABEL, scopeLabel, type StaffScope } from '../../engine/staff';
import { csvCell } from '../../export/csv';
import { listAudit, listTeam, type AuditEntry, type AuditFilter } from '../../sync/calendarAdmin';
import { FEEDBACK_STATUS, type FeedbackStatus } from '../../sync/feedback';
import { noteAuditExport } from '../../sync/staffAdmin';
import { Field, useToast } from '../components';
import { downloadBlob } from '../download';
import { Icon } from '../icons';

const PAGE = 50;
const EXPORT_MAX = 2000;

/** Groups of actions for the filter: each is a set of action prefixes. */
const GROUPS: { id: string; label: string; prefixes: string[] }[] = [
  { id: '', label: 'Everything', prefixes: [] },
  { id: 'people', label: 'Student accounts and removals', prefixes: ['person.', 'student_data.'] },
  { id: 'staff', label: 'Team and staff', prefixes: ['staff.', 'role.'] },
  { id: 'calendar', label: 'Calendars and exam routines', prefixes: ['draft.', 'status.', 'exams.'] },
  { id: 'catalog', label: 'Programmes and courses', prefixes: ['catalog.', 'offered.'] },
  { id: 'content', label: 'Announcements and email', prefixes: ['announcement.', 'email.'] },
  { id: 'reports', label: 'Reports', prefixes: ['feedback.'] },
  { id: 'site', label: 'Site, sign-ups and usernames', prefixes: ['site.', 'signup.', 'username.'] },
  { id: 'data', label: 'Data requests', prefixes: ['data_request.'] },
  { id: 'audit', label: 'Audit log exports', prefixes: ['audit.'] },
];

const LABEL: Record<string, string> = {
  'draft.created': 'created a draft',
  'draft.edited': 'edited a draft',
  'draft.deleted': 'deleted a draft',
  'status.submitted': 'submitted for approval',
  'status.published': 'published',
  'status.rejected': 'rejected',
  'status.draft': 'reopened a draft',
  'role.set': 'changed a role',
  'staff.set': 'appointed or changed a staff member',
  'staff.removed': 'removed a staff member',
  'staff.two_step_reset': 'reset a staff member’s two-step sign-in',
  'catalog.draft': 'started a catalog draft',
  'catalog.edited': 'edited a catalog draft',
  'catalog.deleted': 'deleted a catalog draft',
  'catalog.published': 'published the catalog',
  'announcement.draft': 'drafted an announcement',
  'announcement.edited': 'edited an announcement',
  'announcement.published': 'published an announcement',
  'announcement.archived': 'took down an announcement',
  'announcement.deleted': 'deleted an announcement draft',
  'person.suspended': 'suspended an account',
  'person.restored': 'restored an account',
  'person.viewed': 'opened an account’s details',
  'person.signed_out': 'signed an account out everywhere',
  'person.password_reset_sent': 'sent a password reset email',
  'person.username_released': 'released a username',
  'person.removal_requested': 'asked for an account to be removed',
  'person.removal_approved': 'approved a removal (30 days)',
  'person.removal_declined': 'declined a removal request',
  'person.removal_scheduled': 'scheduled an account’s removal (30 days)',
  'person.removal_now': 'removed an account permanently',
  'person.removal_cancelled': 'cancelled an account’s removal',
  'person.removal_withdrawn': 'withdrew a removal request',
  'person.removed': 'account deleted (removal finished)',
  'feedback.status': 'changed a report’s status',
  'feedback.reply': 'replied to a report',
  'feedback.assigned': 'assigned a report',
  'feedback.note': 'added an internal note to a report',
  'feedback.reopened': 'reopened their report',
  'site.notice': 'changed the site notice',
  'site.maintenance': 'changed maintenance mode',
  'site.signups': 'paused or opened sign-ups',
  'site.features': 'changed a feature switch',
  'signup.allowed': 'allowed an address to sign up',
  'signup.unallowed': 'stopped allowing an address',
  'signup.blocked': 'blocked an address',
  'signup.unblocked': 'unblocked an address',
  'username.reserved': 'reserved a username',
  'username.freed': 'freed a reserved username',
  'data_request.added': 'added a data request',
  'data_request.open': 'reopened a data request',
  'data_request.done': 'completed a data request',
  'data_request.declined': 'declined a data request',
  'audit.exported': 'exported the audit log',
  'student_data.exported': 'downloaded a student’s data',
  'student_data.lock_cleared': 'cleared a student’s old data lock',
  'email.sent': 'sent an email',
  'exams.draft': 'saved an exam routine draft',
  'exams.edited': 'edited an exam routine draft',
  'exams.published': 'published an exam routine',
  'exams.deleted': 'deleted an exam routine draft',
  'offered.imported': 'imported offered sections',
};
/** A new action without a label still reads as words: "student_data.lock_cleared" → "student data: lock cleared". */
export const auditLabel = (action: string) => LABEL[action] ?? action.replace('.', ': ').replace(/_/g, ' ');

/** Staff console › Audit log: who did what, filtered by kind of action, person and dates; export as CSV (logged). */
export function AuditLog({ client }: { client: SupabaseClient }) {
  const toast = useToast();
  const [log, setLog] = useState<AuditEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [names, setNames] = useState<Map<string, string> | null>(null);
  const [group, setGroup] = useState('');
  const [actor, setActor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const filter = (): AuditFilter => ({ prefixes: GROUPS.find((g) => g.id === group)?.prefixes, actor: actor || undefined, from: from || undefined, to: to || undefined });

  const load = useCallback(
    async (f: AuditFilter, offset = 0) => {
      try {
        const rows = await listAudit(client, PAGE, f, offset);
        setLog((old) => (offset ? [...(old ?? []), ...rows] : rows));
        setMore(rows.length === PAGE);
        setFailed(false);
      } catch {
        setFailed(true);
        if (!offset) setLog([]);
      }
    },
    [client],
  );
  useEffect(() => {
    void load({});
    // Staff by email; anyone else in the log (a student reopening their report) shows as "a student".
    void listTeam(client).then((t) => setNames(new Map(t.map((m) => [m.user_id, m.is_you ? 'You' : m.email]))), () => {});
  }, [client, load]);

  const who = (a: AuditEntry) =>
    !a.actor ? 'রুটিন' : !names ? `${a.actor.slice(0, 8)}…` : (names.get(a.actor) ?? (a.action === 'feedback.reopened' ? 'A student' : 'A former staff member'));
  const where = (a: AuditEntry) => (a.scope && a.scope_kind ? scopeLabel({ kind: a.scope_kind, scope: a.scope } as StaffScope) : a.scope);
  const extra = (a: AuditEntry) =>
    [
      typeof a.details.version === 'number' ? ` (v${a.details.version})` : '',
      typeof a.details.role !== 'undefined' ? ` → ${a.details.role ? (ROLE_LABEL[a.details.role as keyof typeof ROLE_LABEL] ?? String(a.details.role)) : 'student'}` : '',
      a.scope ? ` · ${where(a)}` : '',
      typeof a.details.note === 'string' && a.details.note ? `: ${a.details.note}` : '',
      typeof a.details.title === 'string' ? `: “${a.details.title}”` : '',
      typeof a.details.username === 'string' ? `: @${a.details.username}` : '',
      a.entity === 'email' && a.entity_id ? `: ${a.entity_id}` : '',
      typeof a.details.reason === 'string' && a.details.reason ? `. Reason: ${a.details.reason}` : '',
      a.action.startsWith('feedback.') && typeof a.details.to === 'string' ? ` → ${FEEDBACK_STATUS[a.details.to as FeedbackStatus] ?? a.details.to}` : '',
    ].join('');
  const when = (a: AuditEntry) => new Date(a.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });

  async function exportCsv() {
    if (busy) return;
    setBusy(true);
    try {
      const f = filter();
      const rows = await listAudit(client, EXPORT_MAX, f);
      const lines = [['When (Dhaka)', 'Who', 'What', 'Details', 'Area', 'Action code'].join(',')];
      for (const a of rows) lines.push([when(a), who(a), auditLabel(a.action), extra(a).replace(/^[\s·:.]+/, ''), a.scope ?? '', a.action].map(csvCell).join(','));
      // The export itself goes in the log, with the filters used.
      await noteAuditExport(client, rows.length, { group, actor: actor || null, from: from || null, to: to || null });
      downloadBlob(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `routine-audit-log-${new Date().toISOString().slice(0, 10)}.csv`);
      toast(`Exported ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}${rows.length === EXPORT_MAX ? ' (the newest 2,000: narrow the filters for older ones)' : ''}.`);
      void load(f);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="adm-audit" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="adm-audit" className="h2">
        Audit log
      </h2>
      <form
        className="flex min-w-0 flex-wrap items-end gap-2"
        role="search"
        aria-label="Filter the audit log"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (from && to && to < from) return toast('“To” is before “From”.');
          void load(filter());
        }}
      >
        <div className="min-w-0 basis-56">
          <Field label="What">
            {(id) => (
              <select id={id} className="input" value={group} onChange={(e) => setGroup(e.target.value)}>
                {GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="min-w-0 basis-56">
          <Field label="Who">
            {(id) => (
              <select id={id} className="input" value={actor} onChange={(e) => setActor(e.target.value)}>
                <option value="">Anyone</option>
                {[...(names ?? new Map<string, string>()).entries()].map(([uid, n]) => (
                  <option key={uid} value={uid}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="min-w-0 basis-40">
          <Field label="From">{(id) => <input id={id} type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        </div>
        <div className="min-w-0 basis-40">
          <Field label="To">{(id) => <input id={id} type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
        <button type="submit" className="btn btn-primary">
          Show
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void exportCsv()}>
          <Icon icon={Download} size={16} /> Export CSV
        </button>
      </form>
      {!log ? (
        <p className="muted">Loading…</p>
      ) : failed && log.length === 0 ? (
        <p role="alert" className="text-[var(--danger)]">
          The audit log couldn’t be loaded. Check your connection and open this page again.
        </p>
      ) : log.length === 0 ? (
        <p className="muted" role="status">
          Nothing matches.
        </p>
      ) : (
        <>
          <ol className="small flex flex-col gap-1" aria-label="Audit entries">
            {log.map((a) => (
              <li key={a.id} className="wrap-safe">
                <span className="muted tabular-nums">{when(a)}</span> · {who(a)} {auditLabel(a.action)}
                {extra(a)}
              </li>
            ))}
          </ol>
          {more && (
            <button type="button" className="btn self-start" onClick={() => void load(filter(), log.length)}>
              Show older
            </button>
          )}
        </>
      )}
    </section>
  );
}
