import { useState } from 'react';
import { SignInForm } from './views/accountViews';

const SKIPPED = 'routine-welcome-skipped';

/** Whether this device chose "Continue without an account" (a per-device choice, not synced). */
export function readWelcomeSkipped(): boolean {
  try {
    return localStorage.getItem(SKIPPED) === '1';
  } catch {
    return false;
  }
}

/** First screen for signed-out visitors when accounts are available. Skipping keeps the offline-only mode. */
export function Welcome({ onSkip }: { onSkip: () => void }) {
  const [skipping, setSkipping] = useState(false);
  return (
    <main id="main" className="safe-x mx-auto flex min-h-dvh w-full max-w-[30rem] min-w-0 flex-col justify-center gap-[var(--space)] py-8">
      <header className="flex flex-col items-center gap-2 text-center">
        <img src="/favicon.svg" alt="" width="56" height="56" />
        <h1 className="h1">
          <span lang="bn">রুটিন</span> · Routine
        </h1>
        <p className="muted wrap-safe">Your class routine, CTs, deadlines and attendance for the trimester, on your phone and laptop. Works offline.</p>
      </header>
      <section className="card pad flex flex-col gap-3" aria-labelledby="welcome-signin">
        <h2 id="welcome-signin" className="h2">
          Sign in
        </h2>
        <p className="small muted">Sign in with your email and password, or get a sign-in link by email. Your routine is backed up and stays in sync on all your devices.</p>
        <SignInForm autoFocusEmail />
      </section>
      <div className="flex flex-col items-center gap-1 text-center">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={skipping}
          onClick={() => {
            setSkipping(true);
            try {
              localStorage.setItem(SKIPPED, '1');
            } catch {
              // Private mode: the choice lasts until the tab closes.
            }
            onSkip();
          }}
        >
          Continue without an account
        </button>
        <p className="small muted wrap-safe">Your data stays on this device. You can sign in later in Settings.</p>
        <p className="small muted">
          Unofficial student project, not affiliated with any university ·{' '}
          <a href="#/privacy" className="underline">
            Privacy
          </a>
        </p>
      </div>
    </main>
  );
}
