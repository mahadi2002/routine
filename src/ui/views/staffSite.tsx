import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CATALOG } from '../../db/repo';
import { findDepartment } from '../../engine/catalog';
import { intakeName } from '../../engine/profile';
import {
  listDataRequests,
  listReservedUsernames,
  listSignupLists,
  reserveUsername,
  saveDataRequest,
  setSignupAllowed,
  setSignupBlocked,
  setSiteSetting,
  staffUsage,
  type DataRequest,
  type SignupEntry,
  type Usage,
} from '../../sync/staffAdmin';
import { getClient } from '../account';
import { Field, useToast } from '../components';
import { loadSite, useSite } from '../site';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' }) : '');
/** A datetime-local value (Dhaka) ↔ an ISO time. */
const toLocal = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 6 * 3_600_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? `${v}:00+06:00` : null);
const todayDhaka = () => new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);

function Card({ id, title, children, intro }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card pad flex min-w-0 flex-col gap-3">
      <h2 id={id} className="h2">
        {title}
      </h2>
      {intro && <p className="small muted wrap-safe">{intro}</p>}
      {children}
    </section>
  );
}

function useSave() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      // Everyone's app reads the new settings within 10 minutes; this console shows them now.
      await getClient().then(loadSite);
      setError(null);
      toast(done);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const alert = error ? (
    <p role="alert" className="font-semibold text-[var(--danger)]">
      {error}
    </p>
  ) : null;
  return { busy, run, alert, setError };
}

/** Staff console › Site (super admin): the notice, maintenance, feature switches, sign-ups and reserved usernames. */
export function SitePanel({ client }: { client: SupabaseClient }) {
  return (
    <>
      <NoticeCard client={client} />
      <MaintenanceCard client={client} />
      <FeaturesCard client={client} />
      <SignupsCard client={client} />
      <UsernamesCard client={client} />
    </>
  );
}

function NoticeCard({ client }: { client: SupabaseClient }) {
  const site = useSite();
  const [text, setText] = useState(site.notice.text);
  const [from, setFrom] = useState(toLocal(site.notice.starts_at));
  const [until, setUntil] = useState(toLocal(site.notice.ends_at));
  const { busy, run, alert, setError } = useSave();
  useEffect(() => {
    setText(site.notice.text);
    setFrom(toLocal(site.notice.starts_at));
    setUntil(toLocal(site.notice.ends_at));
  }, [site.notice]);
  const save = (e: FormEvent, clear = false) => {
    e.preventDefault();
    if (!clear && text.trim().length > 300) return setError('Keep the notice to 300 characters.');
    if (!clear && from && until && until <= from) return setError('The notice must end after it starts.');
    void run(
      () => setSiteSetting(client, 'notice', clear ? { text: '', starts_at: null, ends_at: null } : { text: text.trim(), starts_at: fromLocal(from), ends_at: fromLocal(until) }),
      clear || !text.trim() ? 'The notice is off.' : 'The notice is saved. Everyone sees it within 10 minutes.',
    );
  };
  return (
    <Card id="site-notice-h" title="Notice for everyone" intro="Shown at the top of every page, before and after sign-in, to students and staff. Plain text, up to 300 characters.">
      <form onSubmit={(e) => save(e)} className="flex flex-col gap-3" noValidate>
        <Field label="Notice">{(id) => <textarea id={id} className="input min-h-24" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-0 basis-56">
            <Field label="From (optional)">{(id) => <input id={id} type="datetime-local" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          </div>
          <div className="min-w-0 basis-56">
            <Field label="Until (optional)">{(id) => <input id={id} type="datetime-local" className="input" value={until} onChange={(e) => setUntil(e.target.value)} />}</Field>
          </div>
        </div>
        {alert}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save notice
          </button>
          {site.notice.text && (
            <button type="button" className="btn" disabled={busy} onClick={(e) => save(e, true)}>
              Take the notice down
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}

function MaintenanceCard({ client }: { client: SupabaseClient }) {
  const site = useSite();
  const [message, setMessage] = useState(site.maintenance.message);
  const { busy, run, alert } = useSave();
  useEffect(() => setMessage(site.maintenance.message), [site.maintenance.message]);
  const on = site.maintenance.on;
  return (
    <Card
      id="site-maint-h"
      title="Maintenance mode"
      intro="While it’s on, students can keep using রুটিন, but nothing syncs: their changes wait on their device and sync when you turn it off. Use it while you change the database."
    >
      <p className="font-semibold" role="status">
        {on ? 'Maintenance is ON. Syncing is paused for everyone.' : 'Maintenance is off.'}
      </p>
      <Field label="Message to students (optional)">{(id) => <input id={id} className="input" maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
      {alert}
      <button
        type="button"
        className={`btn self-start ${on ? 'btn-primary' : 'btn-danger'}`}
        disabled={busy}
        onClick={() => {
          if (!on && !confirm('Turn maintenance on? Syncing pauses for every student until you turn it off.')) return;
          void run(() => setSiteSetting(client, 'maintenance', { on: !on, message: message.trim() }), on ? 'Maintenance is off. Syncing resumes.' : 'Maintenance is on.');
        }}
      >
        {on ? 'Turn maintenance off' : 'Turn maintenance on'}
      </button>
    </Card>
  );
}

const FEATURES: { key: 'push' | 'feedback_screenshots' | 'offered_sections'; label: string; hint: string }[] = [
  { key: 'push', label: 'Phone notifications', hint: 'Off: the setting is hidden and nothing new is scheduled. Reminders already sent still arrive.' },
  { key: 'feedback_screenshots', label: 'Screenshots in reports', hint: 'Off: students can still send reports, without a screenshot.' },
  { key: 'offered_sections', label: 'Offered sections in the degree planner', hint: 'Off: the section finder is hidden.' },
];

function FeaturesCard({ client }: { client: SupabaseClient }) {
  const site = useSite();
  const { busy, run, alert } = useSave();
  return (
    <Card id="site-features-h" title="Feature switches" intro="Turn a feature off without a new release, for example while it misbehaves. Students get the change within 10 minutes.">
      <ul className="flex flex-col gap-2">
        {FEATURES.map((f) => {
          const on = site.features[f.key];
          return (
            <li key={f.key} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
              <span className="min-w-0 flex-1 basis-56">
                <span className="block font-semibold">{f.label}</span>
                <span className="small muted block wrap-safe">{f.hint}</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={f.label}
                className={`btn ${on ? 'btn-primary' : ''}`}
                disabled={busy}
                onClick={() => void run(() => setSiteSetting(client, 'features', { [f.key]: !on }), `${f.label}: ${on ? 'off' : 'on'}.`)}
              >
                {on ? 'On' : 'Off'}
              </button>
            </li>
          );
        })}
      </ul>
      {alert}
    </Card>
  );
}

function SignupsCard({ client }: { client: SupabaseClient }) {
  const site = useSite();
  const toast = useToast();
  const [lists, setLists] = useState<SignupEntry[] | null>(null);
  const [email, setEmail] = useState('');
  const [why, setWhy] = useState('');
  const { busy, run, alert, setError } = useSave();
  const load = useCallback(() => void listSignupLists(client).then(setLists, (e: unknown) => setError(errorText(e))), [client, setError]);
  useEffect(load, [load]);
  const paused = site.signups.paused;
  const add = (list: 'allowed' | 'blocked') => {
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return setError('Enter a whole email address.');
    if (list === 'blocked' && why.trim().length < 3) return setError('Give a reason for blocking it (it goes in the audit log).');
    void run(async () => {
      await (list === 'allowed' ? setSignupAllowed(client, e, true, why.trim() || null) : setSignupBlocked(client, e, true, why.trim()));
      setEmail('');
      setWhy('');
      load();
    }, list === 'allowed' ? `${e} can sign up even when it isn’t a UIU address.` : `${e} can’t sign up.`);
  };
  return (
    <Card
      id="site-signups-h"
      title="Sign-ups"
      intro="Only UIU student addresses (like name241001@bscse.uiu.ac.bd) can sign up. Pausing stops new accounts (existing ones keep working). Allowed addresses can sign up even when paused, and without a student address (for staff). Blocked addresses can never sign up or switch to that address."
    >
      <p className="font-semibold" role="status">
        {paused ? 'New sign-ups are PAUSED.' : 'New sign-ups are open.'}
      </p>
      <button
        type="button"
        className={`btn self-start ${paused ? 'btn-primary' : 'btn-danger'}`}
        disabled={busy}
        onClick={() => void run(() => setSiteSetting(client, 'signups', { paused: !paused }), paused ? 'Sign-ups are open again.' : 'New sign-ups are paused.')}
      >
        {paused ? 'Open sign-ups' : 'Pause new sign-ups'}
      </button>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Field label="Email address">{(id) => <input id={id} type="email" autoComplete="off" spellCheck={false} className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <Field label="Reason">{(id) => <input id={id} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={() => add('allowed')}>
          Allow
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => add('blocked')}>
          Block
        </button>
      </div>
      {alert}
      {lists && lists.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Allowed and blocked addresses">
          {lists.map((l) => (
            <li key={`${l.list}-${l.email}`} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
              <span className="min-w-0 flex-1 basis-56 wrap-safe">
                <span className="font-semibold">{l.email}</span> · {l.list === 'allowed' ? 'Allowed' : 'Blocked'}
                {l.note ? ` · ${l.note}` : ''}
              </span>
              <button
                type="button"
                className="btn"
                aria-label={`${l.list === 'allowed' ? 'Stop allowing' : 'Unblock'} ${l.email}`}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await (l.list === 'allowed' ? setSignupAllowed(client, l.email, false, null) : setSignupBlocked(client, l.email, false, null));
                    load();
                    toast(`${l.email} removed from the list.`);
                  }, 'Saved.')
                }
              >
                {l.list === 'allowed' ? 'Stop allowing' : 'Unblock'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function UsernamesCard({ client }: { client: SupabaseClient }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [name, setName] = useState('');
  const [why, setWhy] = useState('');
  const { busy, run, alert, setError } = useSave();
  const load = useCallback(() => void listReservedUsernames(client).then(setNames, (e: unknown) => setError(errorText(e))), [client, setError]);
  useEffect(load, [load]);
  const change = (n: string, reserved: boolean) => {
    if (why.trim().length < 3) return setError('Give a reason (it goes in the audit log).');
    void run(async () => {
      await reserveUsername(client, n, reserved, why.trim());
      setName('');
      load();
    }, reserved ? `“${n}” is reserved.` : `“${n}” can be used again.`);
  };
  return (
    <Card id="site-names-h" title="Reserved usernames" intro="Names nobody can take, for example a staff member’s name or one used to impersonate someone. To free a name someone uses, release it from their account (Student accounts).">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-44">
          <Field label="Username">{(id) => <input id={id} className="input" autoComplete="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value.toLowerCase())} />}</Field>
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <Field label="Reason">{(id) => <input id={id} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        </div>
        <button type="button" className="btn" disabled={busy || !name.trim()} onClick={() => change(name.trim(), true)}>
          Reserve
        </button>
      </div>
      {alert}
      {names && (
        <details>
          <summary className="cursor-pointer font-semibold">{names.length} reserved names</summary>
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Reserved usernames">
            {names.map((n) => (
              <li key={n}>
                <button type="button" className="btn" aria-label={`Free “${n}”`} disabled={busy} onClick={() => change(n, false)}>
                  {n} ×
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

const KIND_LABEL: Record<DataRequest['kind'], string> = { copy: 'A copy of their data', correct: 'A correction', delete: 'Deletion' };
const KIND_STEPS: Record<DataRequest['kind'], string> = {
  copy: 'They can get everything themselves (Settings › Export downloads a backup file, CSV or calendar). If they can’t, the super admin can download it from their account page; that is logged. Account details are on their account page here.',
  correct: 'Correct account details (programme, username) from their account page, or explain how they change them in Settings.',
  delete: 'Open their account in Student accounts and remove it (or they can delete it themselves in Settings). Then mark this done.',
};

/** Staff console › People › Data requests (super admin): requests by email, tracked to a due date (30 days by default). */
export function DataRequestsPanel({ client }: { client: SupabaseClient }) {
  const [rows, setRows] = useState<DataRequest[] | null>(null);
  const [editing, setEditing] = useState<Partial<DataRequest> | null>(null);
  const { busy, run, alert, setError } = useSave();
  const load = useCallback(() => void listDataRequests(client).then(setRows, (e: unknown) => setError(errorText(e))), [client, setError]);
  useEffect(load, [load]);
  const today = todayDhaka();
  const save = (e: FormEvent) => {
    e.preventDefault();
    const r = editing!;
    if (!r.email?.trim()) return setError('Enter the email address the request came from.');
    if (r.status === 'declined' && (r.notes ?? '').trim().length < 3) return setError('Note why it was declined.');
    void run(async () => {
      await saveDataRequest(client, {
        id: r.id ?? null,
        email: r.email!.trim(),
        kind: r.kind ?? 'copy',
        received_on: r.received_on ?? today,
        due_on: r.due_on ?? null,
        status: r.status ?? 'open',
        notes: r.notes ?? '',
      });
      setEditing(null);
      load();
    }, r.id ? 'Request updated.' : 'Request added.');
  };
  return (
    <Card id="data-req-h" title="Data requests" intro="When a student asks (by email) for a copy of their data, a correction or deletion, note it here so it’s answered by the due date: 30 days unless you set one.">
      {!editing && (
        <button type="button" className="btn btn-primary self-start" onClick={() => setEditing({ kind: 'copy', status: 'open', received_on: today, notes: '' })}>
          Add a request
        </button>
      )}
      {editing && (
        <form onSubmit={save} className="flex flex-col gap-3 rounded-lg border border-[var(--border)] p-3" noValidate aria-label={editing.id ? 'Edit request' : 'New request'}>
          <Field label="From (email)">{(id) => <input id={id} type="email" className="input" value={editing.email ?? ''} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />}</Field>
          <Field label="They asked for">
            {(id) => (
              <select id={id} className="input" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as DataRequest['kind'] })}>
                {(Object.keys(KIND_LABEL) as DataRequest['kind'][]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <p className="small muted wrap-safe">{KIND_STEPS[editing.kind ?? 'copy']}</p>
          <div className="flex flex-wrap gap-3">
            <div className="min-w-0 basis-44">
              <Field label="Received on">{(id) => <input id={id} type="date" max={today} className="input" value={editing.received_on ?? today} onChange={(e) => setEditing({ ...editing, received_on: e.target.value })} />}</Field>
            </div>
            <div className="min-w-0 basis-44">
              <Field label="Due (optional)">{(id) => <input id={id} type="date" className="input" value={editing.due_on ?? ''} onChange={(e) => setEditing({ ...editing, due_on: e.target.value || undefined })} />}</Field>
            </div>
            <div className="min-w-0 basis-44">
              <Field label="Status">
                {(id) => (
                  <select id={id} className="input" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as DataRequest['status'] })}>
                    <option value="open">Open</option>
                    <option value="done">Done</option>
                    <option value="declined">Declined</option>
                  </select>
                )}
              </Field>
            </div>
          </div>
          <Field label="Notes">{(id) => <textarea id={id} className="input min-h-20" maxLength={2000} value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />}</Field>
          {alert}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Save
            </button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!editing && alert}
      {rows &&
        (rows.length === 0 ? (
          <p className="muted">No requests yet.</p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Data requests">
            {rows.map((r) => {
              const late = r.status === 'open' && r.due_on < today;
              return (
                <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block font-semibold wrap-safe">
                      {KIND_LABEL[r.kind]} · {r.email}
                    </span>
                    <span className={`small block wrap-safe ${late ? 'font-semibold text-[var(--danger)]' : 'muted'}`}>
                      {r.status === 'open' ? `${late ? 'Overdue: was due' : 'Due'} ${day(r.due_on)}` : `${r.status === 'done' ? 'Done' : 'Declined'} ${day(r.done_at)}`} · received {day(r.received_on)}
                      {r.notes ? ` · ${r.notes}` : ''}
                    </span>
                  </span>
                  <button type="button" className="btn" aria-label={`Edit the request from ${r.email}`} onClick={() => setEditing(r)}>
                    Edit
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
    </Card>
  );
}

const kb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/** Overview › Usage (admins): counts only, never anything about one student. */
export function UsagePanel({ client }: { client: SupabaseClient }) {
  const [u, setU] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void staffUsage(client).then(setU, (e: unknown) => setError(errorText(e))), [client]);
  if (error) return null;
  const top = (o: Record<string, number>, name: (k: string) => string) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, n]) => `${name(k)} ${n}`)
      .join(' · ');
  return (
    <Card id="usage-h" title="Usage" intro="Counts only. Nothing here is about one student.">
      {!u ? (
        <p className="muted">Loading…</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 wrap-safe" data-testid="usage">
          <dt className="muted">Student accounts</dt>
          <dd className="num">
            {u.students} ({u.set_up} set up, {u.new_7d} new this week)
          </dd>
          <dt className="muted">Signed in recently</dt>
          <dd className="num">
            {u.active_7d} in 7 days, {u.active_30d} in 30 days
          </dd>
          <dt className="muted">Phone reminders</dt>
          <dd className="num">
            {u.push_students} students, {u.push_devices} devices
          </dd>
          <dt className="muted">Open reports</dt>
          <dd className="num">{u.reports_open}</dd>
          <dt className="muted">Saved items</dt>
          <dd className="num">{u.records}</dd>
          <dt className="muted">Storage</dt>
          <dd className="num">
            {Object.entries(u.storage_bytes)
              .map(([b, n]) => `${b} ${kb(n)}`)
              .join(' · ') || 'none'}
          </dd>
          <dt className="muted">By programme</dt>
          <dd>{top(u.by_programme, (k) => findDepartment(CATALOG, k)?.program ?? (k === 'unknown' ? 'not set' : k))}</dd>
          <dt className="muted">By intake</dt>
          <dd>{top(u.by_intake, (k) => (k === 'unknown' ? 'not set' : intakeName(k)))}</dd>
        </dl>
      )}
    </Card>
  );
}
