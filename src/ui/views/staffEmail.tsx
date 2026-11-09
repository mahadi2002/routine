import type { SupabaseClient } from '@supabase/supabase-js';
import { Send } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CATALOG } from '../../db/repo';
import { ROLE_LABEL, type StaffRole } from '../../engine/staff';
import { Dialog, Field, useToast } from '../components';
import { Icon } from '../icons';

type Audience = 'student' | 'rep' | 'admin' | 'super_admin';
const GROUPS: { id: Audience; label: string; rank: number }[] = [
  { id: 'student', label: 'Students', rank: 0 },
  { id: 'rep', label: ROLE_LABEL.rep, rank: 1 },
  { id: 'admin', label: ROLE_LABEL.admin, rank: 2 },
  { id: 'super_admin', label: ROLE_LABEL.super_admin, rank: 3 },
];
const RANK: Record<StaffRole, number> = { rep: 1, admin: 2, super_admin: 3 };

interface Sent {
  id: string;
  sender_email: string | null;
  subject: string;
  recipients: number;
  sent: number;
  failed: number;
  status: 'sending' | 'done' | 'failed';
  created_at: string;
}
interface Reply {
  configured?: boolean;
  sent?: number;
  failed?: number;
  error?: string;
}

async function call(client: SupabaseClient, body: object): Promise<Reply> {
  const { data, error } = await client.functions.invoke<Reply>('staff-email', { body });
  if (error) throw new Error('Couldn’t reach the email service. Check your connection and try again.');
  if (data?.error) throw new Error(data.error);
  return data ?? {};
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Staff console › Email: write to students and to staff at your rank or below. The server enforces the rank rule. */
export function EmailPanel({ client, role }: { client: SupabaseClient; role: StaffRole }) {
  const toast = useToast();
  const groups = GROUPS.filter((g) => g.rank <= RANK[role]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [roles, setRoles] = useState<Audience[]>([]);
  const [programme, setProgramme] = useState('');
  const [intake, setIntake] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [history, setHistory] = useState<Sent[] | null>(null);

  const loadHistory = useCallback(() => {
    void Promise.resolve(client.rpc('email_history')).then(({ data }) => setHistory((data ?? []) as Sent[]), () => setHistory([]));
  }, [client]);
  useEffect(() => {
    void call(client, { action: 'status' }).then((r) => setConfigured(!!r.configured), () => setConfigured(false));
    loadHistory();
  }, [client, loadHistory]);

  const students = roles.includes('student');
  const payload = { roles, programme: students ? programme : '', intake: students ? intake : '', subject, body };
  const ready = subject.trim().length >= 3 && body.trim().length >= 3;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const review = () =>
    run(async () => {
      const { data, error: e } = await client.rpc('email_preview', { target_roles: roles, programme: payload.programme, intake_code: payload.intake });
      if (e) throw new Error(e.message);
      if (!data) throw new Error('Nobody matches that choice.');
      setConfirming(data as number);
    });
  const send = () =>
    run(async () => {
      setConfirming(null);
      const r = await call(client, { action: 'send', ...payload });
      toast(r.failed ? `Sent to ${r.sent ?? 0}; ${r.failed} couldn’t be delivered.` : `Sent to ${r.sent ?? 0}.`);
      setSubject('');
      setBody('');
      loadHistory();
    });
  const test = () =>
    run(async () => {
      await call(client, { action: 'test', subject, body });
      toast('Test sent to your own email.');
    });

  return (
    <div className="grid min-w-0 gap-[var(--space)] xl:grid-cols-[3fr_2fr]">
      <section aria-labelledby="email-h" className="card pad flex min-w-0 flex-col gap-3">
        <h2 id="email-h" className="h2">
          Write an email
        </h2>
        {configured === false && (
          <p role="status" className="wrap-safe rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
            Email isn’t set up yet, so nothing can be sent. It needs an email service key added on the server.
          </p>
        )}
        <fieldset className="flex min-w-0 flex-col gap-1">
          <legend className="label">Send to</legend>
          <div className="flex flex-wrap gap-x-4">
            {groups.map((g) => (
              <label key={g.id} className="flex min-h-[var(--tap)] items-center gap-2">
                <input type="checkbox" checked={roles.includes(g.id)} onChange={(e) => setRoles((r) => (e.target.checked ? [...r, g.id] : r.filter((x) => x !== g.id)))} />
                {g.label}
              </label>
            ))}
          </div>
        </fieldset>
        {students && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Students in (optional)">
              {(id) => (
                <select id={id} className="input" value={programme} onChange={(e) => setProgramme(e.target.value)}>
                  <option value="">Every programme</option>
                  {CATALOG.schools.flatMap((s) => s.departments).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.program ?? d.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Intake code (optional)" hint="For example 241 for Spring 2024">
              {(id) => <input id={id} className="input" inputMode="numeric" maxLength={3} value={intake} onChange={(e) => setIntake(e.target.value.replace(/\D/g, ''))} />}
            </Field>
          </div>
        )}
        <Field label="Subject">{(id) => <input id={id} className="input" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
        <Field label="Message">{(id) => <textarea id={id} className="input min-h-44" maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
        <p className="small muted wrap-safe">Each person gets their own copy, so nobody sees who else received it. Every send is written to the audit log.</p>
        {error && (
          <p role="alert" className="small wrap-safe text-[var(--danger)]">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={busy || !ready || !configured} onClick={() => void test()}>
            Send me a test
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !ready || !roles.length || !configured} onClick={() => void review()}>
            <Icon icon={Send} size={18} /> Review and send
          </button>
        </div>
      </section>
      <section aria-labelledby="email-sent-h" className="card pad flex min-w-0 flex-col gap-2">
        <h2 id="email-sent-h" className="h2">
          Sent
        </h2>
        {history === null ? (
          <p className="muted">Loading…</p>
        ) : history.length ? (
          <ul className="flex flex-col">
            {history.map((h) => (
              <li key={h.id} className="min-w-0 border-t border-[var(--rule)] py-2 first:border-t-0">
                <p className="font-semibold wrap-safe">{h.subject}</p>
                <p className="small muted wrap-safe">
                  {new Date(h.created_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' })} · {h.status === 'sending' ? `sending to ${h.recipients}` : `${h.sent} of ${h.recipients} delivered`}
                  {h.sender_email ? ` · ${h.sender_email}` : ''}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing sent yet.</p>
        )}
      </section>
      {confirming !== null && (
        <Dialog title="Send this email?" onClose={() => setConfirming(null)}>
          <p className="wrap-safe">
            “{subject.trim()}” will go to <strong>{confirming}</strong> {confirming === 1 ? 'person' : 'people'}. This can’t be undone.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send()}>
              Send to {confirming}
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(null)}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
