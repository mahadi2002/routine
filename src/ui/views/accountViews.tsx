import { Cloud, CloudOff, Eye, EyeOff, HardDriveDownload, KeyRound, LogIn, Mail, RefreshCw, TriangleAlert } from 'lucide-react';
import { Icon } from '../icons';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { MIN_PASSWORD, passwordProblem, passwordStrength } from '../../engine/password';
import { isStudentEmail, STUDENT_EMAIL_ONLY } from '../../engine/catalog';
import { formatDate, formatTime } from '../../engine/dates';
import { getClient, useAccount } from '../account';
import { TwoFactorGate } from '../twoFactor';
import { Dialog, Field, useToast } from '../components';
import { ROLE_LABEL } from '../../engine/staff';
import { ViewHeader } from './shared';

function syncLine(a: ReturnType<typeof useAccount>): string {
  const s = a.sync;
  if (s.state === 'syncing') return 'Syncing…';
  if (s.state === 'offline') return `Offline. ${s.pending ? `${s.pending} change${s.pending === 1 ? '' : 's'} will sync when you reconnect.` : 'Changes will sync when you reconnect.'}`;
  if (s.state === 'error') return /failed to fetch|network|timed? ?out/i.test(s.error ?? '') ? 'Couldn’t reach the server. It will retry automatically.' : 'Sync failed. It will retry automatically.';
  if (s.state === 'otherAccount') return 'Not syncing: this device has another student’s data.';
  if (s.state === 'paused') return `Syncing is paused for maintenance.${s.pending ? ` ${s.pending} change${s.pending === 1 ? '' : 's'} will sync afterwards.` : ''}`;
  if (!s.lastSyncedAt) return 'Not synced yet.';
  const d = new Date(s.lastSyncedAt);
  const dhaka = new Date(d.getTime() + 6 * 3_600_000).toISOString();
  return `Synced ${formatDate(dhaka.slice(0, 10))}, ${formatTime(dhaka.slice(11, 16))}${s.pending ? ` · ${s.pending} pending` : ''}`;
}

/** Compact status for the sidebar and the phone "More" sheet. */
export function SyncStatus() {
  const a = useAccount();
  if (!a.configured || !a.user) return null;
  const icon = { idle: Cloud, syncing: RefreshCw, offline: CloudOff, error: TriangleAlert, otherAccount: TriangleAlert, paused: CloudOff }[a.sync.state];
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

export type SignInMode = 'signin' | 'signup' | 'link' | 'forgot';
type Mode = SignInMode;

/** A password input with show/hide and, for new passwords, a strength hint. */
export function PasswordField({ label, value, onChange, isNew = false, email = '' }: { label: string; value: string; onChange: (v: string) => void; isNew?: boolean; email?: string }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const strength = passwordStrength(value);
  const problem = value ? passwordProblem(value, email) : null;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          className="input min-w-0 flex-1"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          spellCheck={false}
          aria-describedby={isNew ? `${id}-hint` : undefined}
          minLength={isNew ? MIN_PASSWORD : undefined}
        />
        <button type="button" className="btn" aria-pressed={shown} onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'}>
          <Icon icon={shown ? EyeOff : Eye} />
        </button>
      </div>
      {isNew && (
        <p id={`${id}-hint`} className="small mt-1" aria-live="polite">
          {!value ? (
            <span className="muted">At least {MIN_PASSWORD} characters. A few unrelated words work well.</span>
          ) : (
            <>
              <span className="mr-2 inline-flex gap-0.5 align-middle" aria-hidden="true">
                {[1, 2, 3, 4].map((n) => (
                  <span key={n} className={`h-1.5 w-6 rounded-full ${strength.score >= n ? (strength.score >= 3 ? 'bg-[var(--accent)]' : 'bg-[var(--warn-text)]') : 'bg-[var(--surface-2)]'}`} />
                ))}
              </span>
              <span className="font-semibold">Strength: {strength.label}.</span> <span className="muted">{problem ?? strength.hint ?? ''}</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** Email + password (sign in or create an account), an email link as fallback, Google when enabled, and "Forgot password?". */
export function SignInForm({ autoFocusEmail = false, startIn = 'signin' }: { autoFocusEmail?: boolean; startIn?: Mode }) {
  const a = useAccount();
  const [mode, setMode] = useState<Mode>(startIn);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState<{ to: string; what: 'link' | 'confirm' | 'reset' } | null>(null);
  const [busy, setBusy] = useState(false);
  // The problem stays by the fields until the next attempt, rather than in a toast that fades.
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (a.linkFailed) setError('That link has expired or was already used. Ask for a new one below, and open it in this browser.');
  }, [a.linkFailed]);
  useEffect(() => {
    if (a.authError) setError(a.authError);
  }, [a.authError]);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/failed to fetch|network/i.test(msg) ? 'Could not reach the server. Check your connection and try again.' : msg);
    } finally {
      setBusy(false);
    }
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const to = email.trim();
    // Signing in takes a username too: anything without an @.
    if (mode === 'signin' && to && !to.includes('@')) {
      if (!password) return setError('Enter your password.');
      return guard(() => a.signInWithUsername(to, password));
    }
    if (!EMAIL.test(to)) return setError(mode === 'signin' ? 'Enter your UIU email or your username.' : 'Enter a valid email address.');
    if (mode === 'signin') {
      if (!password) return setError('Enter your password.');
      return guard(() => a.signInWithPassword(to, password));
    }
    if (mode === 'signup' && !isStudentEmail(to)) return setError(STUDENT_EMAIL_ONLY);
    if (mode === 'signup') {
      const problem = passwordProblem(password, to);
      if (problem) return setError(problem);
      return guard(async () => {
        await a.signUp(to, password);
        setSent({ to, what: 'confirm' });
      });
    }
    if (mode === 'link')
      return guard(async () => {
        await a.signInWithEmail(to);
        setSent({ to, what: 'link' });
      });
    return guard(async () => {
      await a.sendPasswordReset(to);
      setSent({ to, what: 'reset' });
    });
  }

  if (sent && sent.what !== 'reset')
    return (
      <EmailCodeForm
        to={sent.to}
        kind={sent.what}
        onBack={() => {
          setSent(null);
          setMode('signin');
          setPassword('');
        }}
      />
    );
  if (sent)
    return (
      <div className="flex flex-col gap-2">
        <p role="status" className="rounded-lg bg-[var(--accent-soft)] p-3">
          If <strong className="wrap-safe">{sent.to}</strong> has an account, we've sent a link to choose a new password. Open it in this browser.
        </p>
        <button
          type="button"
          className="btn btn-ghost self-start"
          onClick={() => {
            setSent(null);
            setMode('signin');
            setPassword('');
          }}
        >
          Back to sign in
        </button>
      </div>
    );

  const submitLabel = { signin: 'Sign in', signup: 'Create account', link: 'Email me a sign-in link', forgot: 'Email me a reset link' }[mode];
  const switchTo = (m: Mode) => {
    setMode(m);
    setPassword('');
    setError(null);
  };
  return (
    <div className="flex flex-col gap-3">
      {mode === 'signup' && <p className="small muted">Create an account with your UIU email (like name123456@bscse.uiu.ac.bd) and a password. We'll email you a code to confirm it.</p>}
      {mode === 'forgot' && <p className="small muted">Enter your email and we'll send a link to choose a new password.</p>}
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field label={mode === 'signin' ? 'UIU email or username' : 'UIU email'}>
          {(id) => (
            <input
              id={id}
              type={mode === 'signin' ? 'text' : 'email'}
              autoComplete={mode === 'signup' ? 'email' : 'username'}
              inputMode="email"
              spellCheck={false}
              autoFocus={autoFocusEmail && matchMedia('(pointer: fine)').matches}
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={mode === 'signin' ? 'name123456@bscse.uiu.ac.bd or your username' : 'name123456@bscse.uiu.ac.bd'}
            />
          )}
        </Field>
        {(mode === 'signin' || mode === 'signup') && <PasswordField label="Password" value={password} onChange={setPassword} isNew={mode === 'signup'} email={email} />}
        {error && (
          <p role="alert" className="small wrap-safe text-[var(--danger)]">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary self-start" disabled={busy}>
          {busy ? 'Please wait…' : submitLabel}
        </button>
      </form>
      <div className="flex flex-wrap gap-x-1 gap-y-0">
        {mode === 'signin' && (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => switchTo('forgot')}>
              Forgot password?
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => switchTo('signup')}>
              Create an account
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => switchTo('link')}>
              Email me a sign-in link instead
            </button>
          </>
        )}
        {mode !== 'signin' && (
          <button type="button" className="btn btn-ghost" onClick={() => switchTo('signin')}>
            {mode === 'signup' ? 'I already have an account' : 'Sign in with a password'}
          </button>
        )}
      </div>
      {googleEnabled && (
        <button type="button" className="btn self-start" disabled={busy} onClick={() => void guard(a.signInWithGoogle)}>
          <Icon icon={LogIn} /> Continue with your UIU Google account
        </button>
      )}
    </div>
  );
}

/**
 * After a confirmation or sign-in email: the student types the code from it here and is signed in, in this tab. The
 * email's link still works, but a code survives what links don't: a mail scanner opening the link first, or the link
 * opening in another app or browser.
 */
function EmailCodeForm({ to, kind, onBack }: { to: string; kind: 'confirm' | 'link'; onBack: () => void }) {
  const a = useAccount();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/failed to fetch|network/i.test(msg) ? 'Could not reach the server. Check your connection and try again.' : msg);
    } finally {
      setBusy(false);
    }
  };
  const digits = code.replace(/\D/g, '');
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="rounded-lg bg-[var(--accent-soft)] p-3">
        We sent {kind === 'confirm' ? 'a code to confirm your account' : 'a sign-in code'} to <strong className="wrap-safe">{to}</strong>. Enter the code from it
        here, or open the link in the email on this device. It can take a minute to arrive, so check your spam folder too.
      </p>
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (digits.length < 6) return setError('Enter the code from the email: at least 6 digits.');
          void run(() => a.verifyEmailCode(to, digits, kind));
        }}
      >
        <Field label="Code from the email">
          {(id) => (
            <input
              id={id}
              className="input max-w-[14rem] tabular-nums tracking-widest"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="small wrap-safe text-[var(--danger)]">
            {error}
          </p>
        )}
        {note && (
          <p role="status" className="small">
            {note}
          </p>
        )}
        <button type="submit" className="btn btn-primary self-start" disabled={busy}>
          {busy ? 'Please wait…' : kind === 'confirm' ? 'Confirm and continue' : 'Sign in'}
        </button>
      </form>
      <div className="flex flex-wrap gap-x-1 gap-y-0">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await a.resendEmail(to, kind);
              setCode('');
              setNote(`We sent a new code to ${to}. Use the newest one.`);
            })
          }
        >
          Send a new code
        </button>
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          Back to sign in
        </button>
      </div>
    </div>
  );
}

/** Sets or changes the password (also used after a reset link and as the "Set a password" prompt). */
export function SetPasswordForm({ onDone, submitLabel = 'Save password' }: { onDone: () => void; submitLabel?: string }) {
  const a = useAccount();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  // Encrypted data: the new password must re-lock the data key. Unless it's unlocked from this visit, that needs the
  // current password or the recovery code; without it, the new password simply won't unlock the data on a new device.
  const askCurrent = a.keyState === 'ready' && !a.canRewrapKey && !a.recovering;
  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const problem = passwordProblem(password, a.user?.email ?? '');
        if (problem) return toast(problem);
        setBusy(true);
        try {
          await a.setPassword(password, current.trim() || undefined);
          toast('Password saved. You can now sign in with your email and password.');
          onDone();
        } catch (err) {
          toast(err instanceof Error ? err.message : String(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <PasswordField label="New password" value={password} onChange={setPassword} isNew email={a.user?.email ?? ''} />
      {askCurrent && (
        <Field label="Current password or recovery code" hint="So your new password also unlocks your encrypted data on other devices. Leave it empty to use your recovery code there instead.">
          {(id) => <input id={id} className="input" type="password" autoComplete="current-password" spellCheck={false} value={current} onChange={(e) => setCurrent(e.target.value)} />}
        </Field>
      )}
      <button type="submit" className="btn btn-primary self-start" disabled={busy}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </form>
  );
}

const PROMPT_KEY = (uid: string) => `routine-password-prompt-${uid}`;

/**
 * After a reset link: choose a new password. After a Google or email-link sign-in with no password
 * yet: offer to set one (once per account on this device).
 */
/** Another student signed out on this device and kept their data: never copy it into this account. */
function OtherAccountPrompt() {
  const a = useAccount();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = (fn: () => Promise<void>, done: string) => async () => {
    setBusy(true);
    try {
      await fn();
      toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog required title="This device has another student’s data" onClose={() => {}}>
      <p>
        Someone else used রুটিন on this device and kept their routine here. To keep it private, it won’t be copied into {a.user?.email ?? 'your account'}.
      </p>
      <div className="flex flex-col gap-2">
        <button type="button" className="btn btn-primary justify-start" disabled={busy} onClick={() => void act(a.replaceDeviceData, 'Their data was removed. Loading yours.')()}>
          Remove their data and load mine
        </button>
        <button type="button" className="btn justify-start" disabled={busy} onClick={() => void act(() => a.signOut(false), 'Signed out. Their data is still on this device.')()}>
          Sign out and leave it as it is
        </button>
      </div>
    </Dialog>
  );
}

export function PasswordPrompts() {
  const a = useAccount();
  const uid = a.user?.id;
  // Read per account on every render: the user arrives after the first render.
  const [dismissedNow, setDismissedNow] = useState<string | null>(null);
  let dismissed = !!uid && dismissedNow === uid;
  try {
    dismissed ||= !!uid && localStorage.getItem(PROMPT_KEY(uid)) === '1';
  } catch {
    // Storage blocked: only this session's choice counts.
  }
  const dismiss = () => {
    try {
      if (uid) localStorage.setItem(PROMPT_KEY(uid), '1');
    } catch {
      // Not remembered; it asks again next time.
    }
    if (uid) setDismissedNow(uid);
  };
  if (a.sync.state === 'otherAccount') return <OtherAccountPrompt />;
  if (a.recovering)
    return (
      <Dialog title="Choose a new password" onClose={a.endRecovery}>
        <p className="small muted">You opened a password reset link. Choose a new password for {a.user?.email ?? 'your account'}.</p>
        <SetPasswordForm onDone={a.endRecovery} />
      </Dialog>
    );
  if (a.needsPassword && !dismissed)
    return (
      <Dialog
        title="Set a password"
        onClose={dismiss}
        footer={
          <button type="button" className="btn" onClick={dismiss}>
            Not now
          </button>
        }
      >
        <p className="small muted">You signed in without a password. Set one so you can also sign in with your email and password. You can do this later in Settings.</p>
        <SetPasswordForm onDone={dismiss} />
      </Dialog>
    );
  return null;
}

/** The account's username: set one (older accounts have none) or change it (once every 30 days). */
function UsernameControl() {
  const a = useAccount();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!a.profile) return null;
  const current = a.profile.username;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="wrap-safe min-w-0">
        {current ? (
          <>
            Username: <strong>{current}</strong>
          </>
        ) : (
          <span className="muted">No username yet. Set one to sign in without typing your email.</span>
        )}
      </p>
      <button
        type="button"
        className="btn"
        onClick={() => {
          setName(current ?? '');
          setError(null);
          setOpen(true);
        }}
      >
        {current ? 'Change username' : 'Set a username'}
      </button>
      {open && (
        <Dialog title={current ? 'Change username' : 'Set a username'} onClose={() => setOpen(false)}>
          <form
            className="flex flex-col gap-3"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                const saved = await a.setUsername(name);
                toast(`Your username is ${saved}`);
                setOpen(false);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="small muted">You can change it once every 30 days. An old username stays reserved for you for 30 days.</p>
            <Field label="Username">
              {(id) => (
                <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value.toLowerCase())} autoCapitalize="none" autoComplete="username" spellCheck={false} maxLength={30} aria-invalid={!!error} />
              )}
            </Field>
            {error && (
              <p role="alert" className="small wrap-safe text-[var(--danger)]">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary self-start" disabled={busy}>
              {busy ? 'Saving…' : 'Save username'}
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** Signed in: change email and set or change the password. */
function SecurityControls() {
  const a = useAccount();
  const toast = useToast();
  const [open, setOpen] = useState<null | 'email' | 'password'>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn" onClick={() => setOpen('email')}>
        <Icon icon={Mail} /> Change email
      </button>
      <button type="button" className="btn" onClick={() => setOpen('password')}>
        <Icon icon={KeyRound} /> {a.needsPassword ? 'Set a password' : 'Change password'}
      </button>
      {open === 'email' && (
        <Dialog title="Change email" onClose={() => setOpen(null)}>
          <p className="small muted">We'll send a confirmation link to the new address{' '}(and, depending on settings, to the current one). The change takes effect once confirmed.</p>
          <form
            className="flex flex-col gap-3"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const to = email.trim();
              if (!EMAIL.test(to)) return toast('Enter a valid email address.');
              if (!a.staff && !isStudentEmail(to)) return toast(STUDENT_EMAIL_ONLY);
              setBusy(true);
              try {
                await a.changeEmail(to);
                toast(`Check ${to} to confirm the change.`);
                setOpen(null);
              } catch (err) {
                toast(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="New email">{(id) => <input id={id} type="email" className="input" autoComplete="email" inputMode="email" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
            <button type="submit" className="btn btn-primary self-start" disabled={busy}>
              {busy ? 'Sending…' : 'Send confirmation'}
            </button>
          </form>
        </Dialog>
      )}
      {open === 'password' && (
        <Dialog title={a.needsPassword ? 'Set a password' : 'Change password'} onClose={() => setOpen(null)}>
          <SetPasswordForm onDone={() => setOpen(null)} />
        </Dialog>
      )}
    </div>
  );
}

/** Settings › Your data: the one choice about where a student's routine is kept, made easy to find. */
export function DeviceCopyCard() {
  const a = useAccount();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!a.configured || !a.user || a.staff) return null;
  return (
    <section id="s-device" className="device-card" aria-labelledby="s-device-title">
      <div className="flex min-w-0 items-start gap-3">
        <span className="device-card-icon" aria-hidden="true">
          <Icon icon={HardDriveDownload} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id="s-device-title" className="h2">
            Save your routine on this device
          </h3>
          <p className="small wrap-safe">
            {a.localCopy ? 'Saved here. রুটিন opens even without internet.' : 'Right now it needs internet to open. Turn this on to carry your routine with you.'}
          </p>
        </div>
        <span className={`device-card-state ${a.localCopy ? 'is-on' : ''}`}>{a.localCopy ? 'On' : 'Off'}</span>
      </div>
      <label className="device-card-toggle">
        <input
          type="checkbox"
          checked={a.localCopy}
          disabled={busy}
          onChange={(e) => {
            const on = e.target.checked;
            setBusy(true);
            void a
              .setLocalCopy(on)
              .then(() => toast(on ? 'Saved on this device.' : 'Removed from this device.'))
              .catch((err: unknown) => toast(err instanceof Error ? err.message : String(err)))
              .finally(() => setBusy(false));
          }}
        />
        <span className="font-semibold">Keep a copy on this device</span>
      </label>
      <p className="small wrap-safe">Your account always keeps your routine too. Leave this off on a shared computer.</p>
    </section>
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
            {a.staff && <span className="small muted"> · {ROLE_LABEL[a.staff.role]}</span>}
          </p>
          {!a.staff && <UsernameControl />}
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
          </div>
          <SecurityControls />
          <TwoFactorSection />
          <EmailChoice />
          <div className="mt-2 flex flex-col gap-2 border-t border-[var(--rule)] pt-4">
            <h3 className="font-semibold text-[var(--danger)]">Danger zone</h3>
            <p className="small muted">Deleting your account removes your routine and everything saved with it.</p>
            <button type="button" className="btn btn-danger self-start" onClick={() => setDeleting(true)}>
              Delete account
            </button>
          </div>
        </>
      ) : (
        <>
          {a.sessionEnded && (
            <p role="status" className="small wrap-safe rounded-lg bg-[var(--accent-soft)] p-3">
              Your sign-in ran out. Sign in again and your routine comes back.
            </p>
          )}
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
          <p>Your data is saved to your account and comes back when you sign in again. {a.localCopy ? 'The copy you chose to keep stays on this device.' : 'It is removed from this device.'}</p>
          <button
            type="button"
            className="btn btn-primary self-start"
            onClick={() =>
              void guard(async () => {
                await a.signOut();
                setSigningOut(false);
                toast('Signed out.');
              })
            }
          >
            Sign out
          </button>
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
            This permanently deletes your account and everything synced to it: your profile and photo, courses, assessments, attendance, events and tasks. Data on this
            device is removed too.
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
        <h2 className="h2">Your account</h2>
        <p>
          রুটিন needs an account, made with your UIU email address. We keep your email, your username, your programme and your intake batch on the server to sign you
          in and set up the app. Your password is never stored by us in readable form. You can delete your account, and everything in it, in Settings.
        </p>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">With an account</h2>
        <ul className="list-inside list-disc">
          <li>We store your email address (or Google account email) to sign you in. If you set a password, only a secure hash of it is stored by our sign-in provider.</li>
          <li>
            Your profile, courses, assessments, attendance, notes, events, tasks and settings are <strong>stored on our server, linked to your account</strong>, so they come back
            whenever you sign in, on any device. They are not encrypted with a key of their own, so <strong>the রুটিন super admin and anyone running its database can technically read them</strong>.
            When the super admin downloads a student’s data, it needs two-step sign-in and a stated reason, and it is recorded in the audit log.
          </li>
          <li>So a refresh is quick, an open tab keeps a temporary copy of your data. It goes when you close the tab or sign out.</li>
          <li>Your data is removed from a device when you sign out, and you’re signed out automatically after a day without using it. It only stays on a device if you turn on “Keep a copy on this device” in Settings.</li>
          <li>Database rules also ensure that, apart from the super admin access described above, only your signed-in account can read or change your data.</li>
          <li>
            If you turn on the calendar link, your app uploads the calendar file it makes (your classes, CTs and tasks) to a private folder, so calendar apps can follow
            it. That file is not encrypted: it has to be readable by your calendar app.
          </li>
          <li>Deleted items are kept as small "deleted" markers so your other devices remove them too.</li>
          <li>We do not sell data, show ads, or track you. We count page views and visits with Cloudflare Web Analytics, which uses no cookies and nothing that identifies you; it only tells us how many people use the site.</li>
          <li>
            Your student ID is part of your profile. Like the rest of your data, only your signed-in account and, as described above, the super admin can read it. It is never put in section templates, exports, the
            admin audit log or anything other students can see.
          </li>
          <li>
            If you add a profile photo, it is resized on your device and stored in a private folder that only your account can read. Removing it deletes the file.
          </li>
          <li>When you share a section template you can choose to show your name on it. It is off by default; your email and student ID are never shown.</li>
          <li>
            When you send feedback or a bug report, we keep your message, the page you were on, your app version, browser, system, screen size, language, programme and batch (all shown to you before
            sending), and any screenshot you add. Only you and the রুটিন admins can read them. Screenshots are redrawn on your device first, which removes location and camera details.
          </li>
          <li>
            The রুটিন super admin and the admins who look after accounts can see your account details: your email, username, programme and intake, when you joined and last signed in,
            whether setup is finished and two-step sign-in is on, how many phones get your reminders and how many items you&apos;ve saved, and the reports you sent. Admins can&apos;t see
            your routine, courses, tasks or marks in the console: only the super admin can download them, as described above. Every time a staff member opens your account details, or suspends or removes an account, it&apos;s
            recorded in an audit log.
          </li>
        </ul>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Section templates</h2>
        <p>
          If you share a section template, it contains only the course code, section, title, teacher name, class days, times and rooms, plus your display name if you tick
          "Show my name". It never contains your email, your student ID, or anything from your personal planner. Reports are visible only to you and update a public count.
        </p>
      </section>
      <section className="card pad flex flex-col gap-2">
        <h2 className="h2">Deleting your account</h2>
        <p>
          Settings → Account and sync → Delete account removes your account, all synced data (including your profile), your profile photo and any report screenshots immediately.
          Templates you shared stay available, no longer linked to you.
        </p>
        <p>
          If an account breaks the terms (for example spam or a fake sign-up), the super admin can remove it. It&apos;s signed out at once and, unless it must go immediately, deleted
          after 30 days, during which the removal can be cancelled. Admins can only ask the super admin to remove an account.
        </p>
      </section>
      <p className="small muted">Questions: contact the project maintainers through the repository.</p>
    </article>
  );
}

/** Two-step sign-in for any account. Staff need it, and it must be on before someone can be appointed. */
function TwoFactorSection() {
  const a = useAccount();
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [setting, setSetting] = useState(false);
  useEffect(() => {
    void getClient().then(async (c) => {
      setClient(c);
      const { data } = await c.auth.mfa.listFactors();
      setOn(!!data?.totp.some((f) => f.status === 'verified'));
    });
  }, []);
  if (on === null) return null;
  return (
    <section aria-labelledby="s-2fa" className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
      <h3 id="s-2fa" className="font-semibold">
        Two-step sign-in
      </h3>
      {on ? (
        <p className="small muted">On. After your password, রুটিন asks for the 6-digit code from your authenticator app.</p>
      ) : setting && client ? (
        <TwoFactorGate
          client={client}
          reason="account"
          onVerified={() => {
            setOn(true);
            setSetting(false);
            a.refreshStaff();
          }}
        />
      ) : (
        <>
          <p className="small muted">Off. Turn it on to protect your account with a code from an authenticator app. Staff must turn it on before they can be appointed.</p>
          <button type="button" className="btn self-start" onClick={() => setSetting(true)}>
            Turn on two-step sign-in
          </button>
        </>
      )}
    </section>
  );
}

/** Whether this student gets announcements from রুটিন's staff by email. Account emails (sign-in, reset) always go. */
function EmailChoice() {
  const a = useAccount();
  const uid = a.user?.id;
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!uid || a.staff) return;
    void getClient()
      .then((c) => c.from('email_opt_outs').select('user_id').eq('user_id', uid).maybeSingle())
      .then(({ data, error }) => setOn(error ? null : !data), () => setOn(null));
  }, [uid, a.staff]);
  if (!uid || a.staff || on === null) return null;
  const change = async (next: boolean) => {
    const c = await getClient();
    const { error } = next ? await c.from('email_opt_outs').delete().eq('user_id', uid) : await c.from('email_opt_outs').insert({ user_id: uid });
    if (!error) setOn(next);
  };
  return (
    <div>
      <h3 className="font-semibold">Notifications</h3>
      <label className="flex min-h-[var(--tap)] items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => void change(e.target.checked)} />
        Send me announcements by email
      </label>
    </div>
  );
}
