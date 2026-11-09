import { Copy, Download, KeyRound, LockKeyhole } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAccount } from './account';
import { Field, useToast } from './components';
import { downloadBlob } from './download';
import { Icon } from './icons';

/**
 * Your data is end-to-end encrypted: on a new device, the account password unlocks it after sign-in. When it can't
 * (Google or email-link sign-in, or a password reset), the student types the password or the recovery code here.
 */
export function UnlockScreen() {
  const a = useAccount();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [emailed, setEmailed] = useState(false);
  async function sendLink() {
    const email = a.user?.email;
    if (!email) return;
    setError(null);
    try {
      await a.sendPasswordReset(email);
      setEmailed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!secret.trim()) return setError('Enter your password or your recovery code.');
    setBusy(true);
    setError(null);
    try {
      await a.unlockData(secret.trim());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(/failed to fetch|network/i.test(msg) ? 'Couldn’t reach the server. Check your connection and try again.' : msg);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8">
      <header className="flex flex-col items-center gap-2 text-center">
        <Icon icon={LockKeyhole} size={40} />
        <h1 className="h1">Unlock your data</h1>
        <p className="muted wrap-safe">
          We’re moving your older data to your account. Enter your password or recovery code once, and you won’t be asked again.
        </p>
      </header>
      <form onSubmit={submit} noValidate className="card pad flex flex-col gap-3">
        <Field label="Password or recovery code">
          {(id) => <input id={id} className="input" type="password" autoComplete="current-password" spellCheck={false} value={secret} onChange={(e) => setSecret(e.target.value)} />}
        </Field>
        {error && (
          <p role="alert" className="small wrap-safe text-[var(--danger)]">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary self-start" disabled={busy}>
          <Icon icon={KeyRound} /> {busy ? 'Unlocking…' : 'Unlock'}
        </button>
        <p className="small muted wrap-safe">Forgot your password and lost your recovery code? We’ll email you a link that opens your data and lets you choose a new password.</p>
        {emailed ? (
          <p role="status" className="small wrap-safe">
            Check your email and open the link on this device.
          </p>
        ) : (
          <button type="button" className="btn self-start" onClick={() => void sendLink()}>
            Email me a recovery link
          </button>
        )}
      </form>
    </main>
  );
}

/** The new recovery code, shown once as its own screen. It stays until the student says it's saved somewhere safe. */
export function RecoveryCodeScreen() {
  const a = useAccount();
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const code = a.recoveryCode;
  if (!code) return null;
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8">
      <header className="flex flex-col items-center gap-2 text-center">
        <Icon icon={KeyRound} size={40} />
        <h1 className="h1">Save your recovery code</h1>
        <p className="muted wrap-safe">
          Your data is now encrypted. If you forget your password, or sign in with Google on a new device, this code unlocks it. You can also get back in with a link
          sent to your email.
        </p>
      </header>
      <section className="card pad flex flex-col gap-3" aria-label="Your recovery code">
        <p className="num text-center text-lg font-bold tracking-wider select-all" data-testid="recovery-code">
          {code}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn"
            onClick={() =>
              void navigator.clipboard.writeText(code).then(
                () => toast('Recovery code copied'),
                () => toast('Couldn’t copy. Select the code and copy it, or download it.'),
              )
            }
          >
            <Icon icon={Copy} /> Copy
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => downloadBlob(new Blob([`রুটিন recovery code

${code}

Keep this safe. It unlocks your encrypted data.
`], { type: 'text/plain' }), 'routine-recovery-code.txt')}
          >
            <Icon icon={Download} /> Download
          </button>
        </div>
        <label className="flex min-h-[var(--tap)] items-center gap-2">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          I’ve saved my recovery code somewhere safe.
        </label>
        <button type="button" className="btn btn-primary self-start" disabled={!saved} onClick={a.recoveryCodeSaved}>
          Continue
        </button>
      </section>
    </main>
  );
}

/** While the data key is checked, or when it couldn't be reached (offline on a first visit). */
export function KeyWaitScreen({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return null; // The loading screen from index.html is still showing.
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8 text-center">
      {failed ? (
        <>
          <h1 className="h1">Couldn’t open your data</h1>
          <p className="muted wrap-safe">রুটিন couldn’t reach the server to get your locked key, and this device hasn’t opened your data before. Check your connection and try again.</p>
          <button type="button" className="btn btn-primary self-center" onClick={onRetry}>
            Try again
          </button>
        </>
      ) : (
        <p className="muted" aria-live="polite">
          Opening your data…
        </p>
      )}
    </main>
  );
}

/** A staff account whose end date has passed: it's not a student's account, so it gets no planner and no data key. */
export function StaffEndedScreen({ ended }: { ended: string }) {
  const account = useAccount();
  const [busy, setBusy] = useState(false);
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8 text-center">
      <h1 className="h1">Your staff access has ended</h1>
      <p className="muted wrap-safe">
        It ended on {new Date(ended).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'long' })}. If you still need it, ask the super admin to extend it. To use রুটিন as a
        student, sign in with your student account.
      </p>
      <button type="button" className="btn btn-primary self-center" disabled={busy} onClick={() => (setBusy(true), void account.signOut(false).finally(() => setBusy(false)))}>
        Sign out
      </button>
    </main>
  );
}
