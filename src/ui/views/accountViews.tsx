import { Cloud, CloudOff, LogIn, RefreshCw, TriangleAlert } from 'lucide-react';
import { Icon } from '../icons';
import { useState, type FormEvent } from 'react';
import { formatDate, formatTime } from '../../engine/dates';
import { useAccount } from '../account';
import { Dialog, Field, useToast } from '../components';
import { ViewHeader } from './shared';

function syncLine(a: ReturnType<typeof useAccount>): string {
  const s = a.sync;
  if (s.state === 'syncing') return 'Syncing…';
  if (s.state === 'offline') return `Offline. ${s.pending ? `${s.pending} change${s.pending === 1 ? '' : 's'} will sync when you reconnect.` : 'Changes will sync when you reconnect.'}`;
  if (s.state === 'error') return `Sync failed: ${s.error ?? 'unknown error'}. It will retry automatically.`;
  if (!s.lastSyncedAt) return 'Not synced yet.';
  const d = new Date(s.lastSyncedAt);
  const dhaka = new Date(d.getTime() + 6 * 3_600_000).toISOString();
  return `Synced ${formatDate(dhaka.slice(0, 10))}, ${formatTime(dhaka.slice(11, 16))}${s.pending ? ` · ${s.pending} pending` : ''}`;
}

/** Compact status for the sidebar and the phone "More" sheet. */
export function SyncStatus() {
  const a = useAccount();
  if (!a.configured || !a.user) return null;
  const icon = { idle: Cloud, syncing: RefreshCw, offline: CloudOff, error: TriangleAlert }[a.sync.state];
  return (
    <a href="#/settings" className="small muted flex min-h-[var(--tap)] min-w-0 items-center gap-2 px-3" aria-live="polite">
      <Icon icon={icon} size={16} />
      <span className="truncate-safe" title={syncLine(a)}>
        {syncLine(a)}
      </span>
    </a>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Google sign-in shows only once the provider is set up in Supabase (VITE_AUTH_GOOGLE=1). */
const googleEnabled = import.meta.env.VITE_AUTH_GOOGLE === '1';

/** Email magic link (and Google, when enabled). Used in Settings and on the welcome screen. */
export function SignInForm({ autoFocusEmail = false }: { autoFocusEmail?: boolean }) {
  const a = useAccount();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast(/failed to fetch|network/i.test(msg) ? 'Could not reach the server. Check your connection and try again.' : msg);
    } finally {
      setBusy(false);
    }
  };

  async function sendLink(e: FormEvent) {
    e.preventDefault();
    if (!EMAIL.test(email.trim())) return toast('Enter a valid email address.');
    await guard(async () => {
      await a.signInWithEmail(email.trim());
      setSent(email.trim());
    });
  }

  if (sent)
    return (
      <p role="status" className="rounded-lg bg-[var(--accent-soft)] p-3">
        Check <strong className="wrap-safe">{sent}</strong> for a sign-in link (and your spam folder). You can close this tab; the link brings you back.
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={sendLink} className="flex flex-wrap items-end gap-2" noValidate>
        <div className="min-w-0 flex-1 basis-56">
          <Field label="Email">
            {(id) => (
              <input
                id={id}
                type="email"
                autoComplete="email"
                inputMode="email"
                spellCheck={false}
                autoFocus={autoFocusEmail && matchMedia('(pointer: fine)').matches}
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            )}
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Sending…' : 'Email me a sign-in link'}
        </button>
      </form>
      {googleEnabled && (
        <button type="button" className="btn self-start" disabled={busy} onClick={() => void guard(a.signInWithGoogle)}>
          <Icon icon={LogIn} /> Continue with Google
        </button>
      )}
    </div>
  );
}

export function AccountSection() {
  const a = useAccount();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast(/failed to fetch|network/i.test(msg) ? 'Could not reach the server. Check your connection and try again.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card pad flex flex-col gap-3" aria-labelledby="s-account">
      <h2 id="s-account" className="h2">
        Account and sync
      </h2>
      {!a.configured ? (
        <p className="small muted">
          Accounts are not set up on this copy of রুটিন, so everything stays on this device. Use the JSON backup below to move data between devices.
        </p>
      ) : !a.ready ? (
        <p className="small muted" aria-busy="true">
          Checking your session…
        </p>
      ) : a.user ? (
        <>
          <p className="wrap-safe">
            Signed in as <strong>{a.user.email ?? 'your account'}</strong>
            {a.isRep && <span className="small muted"> · rep</span>}
          </p>
          <p className="small muted" aria-live="polite">
            {syncLine(a)}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={a.sync.state === 'syncing'} onClick={a.syncNow}>
              <Icon icon={RefreshCw} /> Sync now
            </button>
            <button type="button" className="btn" onClick={() => setSigningOut(true)}>
              Sign out
            </button>
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
              Delete account
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="small muted">
            Optional. Sign in to back up your routine and keep your phone and laptop in step. Everything keeps working offline.{' '}
            <a href="#/privacy" className="underline">
              Privacy
            </a>
          </p>
          <SignInForm />
        </>
      )}

      {signingOut && (
        <Dialog title="Sign out" onClose={() => setSigningOut(false)}>
          <p>Your data is saved to your account first. Keep a copy on this device?</p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="btn justify-start"
              onClick={() =>
                void guard(async () => {
                  await a.signOut(false);
                  setSigningOut(false);
                  toast('Signed out. Your data is still on this device.');
                })
              }
            >
              Sign out, keep data on this device
            </button>
            <button
              type="button"
              className="btn btn-danger justify-start"
              onClick={() =>
                void guard(async () => {
                  await a.signOut(true);
                  setSigningOut(false);
                  toast('Signed out and removed your data from this device.');
                })
              }
            >
              Sign out and remove data from this device (shared computer)
            </button>
          </div>
        </Dialog>
      )}

      {deleting && (
        <Dialog
          title="Delete account"
          onClose={() => setDeleting(false)}
          footer={
            <button
              type="button"
              className="btn btn-danger"
              disabled={confirmText.trim().toLowerCase() !== 'delete' || busy}
              onClick={() =>
                void guard(async () => {
                  await a.deleteAccount();
                  setDeleting(false);
                  toast('Your account and synced data were deleted.');
                })
              }
            >
              Delete my account
            </button>
          }
        >
          <p>
            This permanently deletes your account and everything synced to it: courses, assessments, attendance, events and tasks. Data on this device is removed too.
            Section templates you shared stay available to classmates, without your name.
          </p>
          <p className="small muted">Export a JSON backup first if you want to keep a copy.</p>
          <Field label='Type "delete" to confirm'>{(id) => <input id={id} className="input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />}</Field>
        </Dialog>
      )}
    </section>
  );
}

export function PrivacyView() {
  return (
    <article className="flex min-w-0 max-w-[48rem] flex-col gap-3">
      <ViewHeader title="Privacy" sub="Plain-language summary. রুটিন is an unofficial student project." />
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Without an account</h2>
        <p>
          Everything you enter, including your profile (name, department, student ID and admission trimester), stays in this browser on this device. Nothing is sent anywhere.
          Clearing site data deletes it, so export a backup now and then.
        </p>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">With an account</h2>
        <ul className="list-inside list-disc">
          <li>We store your email address (or Google account email) to sign you in.</li>
          <li>Your profile, courses, assessments, attendance, notes, events, tasks and settings are copied to our database so your devices stay in step.</li>
          <li>Database rules ensure only your signed-in account can read or change your data.</li>
          <li>Deleted items are kept as small "deleted" markers so your other devices remove them too.</li>
          <li>We do not sell data, show ads, or use analytics trackers.</li>
          <li>
            Your student ID is part of your profile. Like the rest of your data, only your signed-in account can read it. It is never put in section templates, exports, the
            admin audit log or anything other students can see.
          </li>
        </ul>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Section templates</h2>
        <p>
          If you share a section template, it contains only the course code, section, title, teacher name, class days, times and rooms. It does not contain your name, your
          email, or anything from your personal planner. Reports are visible only to you and update a public count.
        </p>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Deleting your account</h2>
        <p>
          Settings → Account and sync → Delete account removes your account and all synced data immediately. Templates you shared stay available, no longer linked to you.
        </p>
      </section>
      <p className="small muted">Questions: contact the project maintainers through the repository.</p>
    </article>
  );
}
