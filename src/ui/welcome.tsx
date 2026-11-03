import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { hasAnyVault } from '../sync/vault';
import { exportBackup } from '../db/backup';
import { downloadBlob } from './download';
import { useData } from './data';
import { Icon } from './icons';
import { SignInForm } from './views/accountViews';

/**
 * The first screen for anyone not signed in: রুটিন needs an account. A device that already has a routine from
 * before accounts were required is asked to sign in or create one; its data then moves into that account.
 */
export function Welcome() {
  const data = useData();
  const hasLocal = !!data.profile;
  const [saved, setSaved] = useState(false);
  // A routine sealed on this device (signed out, kept): it opens again after signing in.
  const [sealed, setSealed] = useState(false);
  useEffect(() => {
    if (!hasLocal) void hasAnyVault().then(setSealed, () => setSealed(false));
  }, [hasLocal]);
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8">
      <header className="flex flex-col items-center gap-2 text-center">
        <img src="/favicon.svg" alt="" width="56" height="56" />
        <h1 className="h1">
          <span lang="bn">রুটিন</span> · Routine
        </h1>
        <p className="muted wrap-safe">Your class routine, CTs, deadlines and attendance for the trimester, on your phone and laptop.</p>
      </header>
      {!hasLocal && sealed && (
        <section className="card pad flex flex-col gap-2" aria-labelledby="welcome-local">
          <h2 id="welcome-local" className="h2">
            Your routine is still on this device
          </h2>
          <p className="small wrap-safe">It’s encrypted. Sign in, then unlock it with your password or recovery code.</p>
        </section>
      )}
      {hasLocal && (
        <section className="card pad flex flex-col gap-2" aria-labelledby="welcome-local">
          <h2 id="welcome-local" className="h2">
            Your routine is still on this device
          </h2>
          <p className="small wrap-safe">
            রুটিন now needs an account. Sign in or create one with your UIU email, and the routine on this device moves into it. Nothing is deleted. To be safe, keep a
            copy first.
          </p>
          <button
            type="button"
            className="btn self-start"
            onClick={() =>
              void exportBackup(data.db).then((b) => {
                downloadBlob(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }), `routine-backup-${data.today}.json`);
                setSaved(true);
              })
            }
          >
            <Icon icon={Download} /> {saved ? 'Copy saved' : 'Save a copy (JSON)'}
          </button>
        </section>
      )}
      <section className="card pad flex flex-col gap-3" aria-labelledby="welcome-signin">
        <h2 id="welcome-signin" className="h2">
          Sign in
        </h2>
        <p className="small muted">Use your UIU email or username and password, or get a sign-in link by email. Your routine is backed up and stays in sync on all your devices.</p>
        <SignInForm autoFocusEmail />
      </section>
      <p className="small muted text-center">
        Unofficial student project, not affiliated with any university ·{' '}
        <a href="#/privacy" className="underline">
          Privacy
        </a>{' '}
        ·{' '}
        <a href="#/terms" className="underline">
          Terms
        </a>{' '}
        ·{' '}
        <a href="#/developer" className="underline">
          About
        </a>
      </p>
    </main>
  );
}
