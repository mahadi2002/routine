import { LogOut } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useAccount } from './account';
import { useToast } from './components';
import { useRoute } from './hooks';
import { Icon } from './icons';
import { SiteNotice } from './site';
import { PasswordPrompts, PrivacyView } from './views/accountViews';

const AdminView = lazy(() => import('./views/AdminView'));

/**
 * The whole app for a staff account. Staff accounts are separate from student ones: no planner, no profile,
 * no syncing of this device's student data. A staff member who is also a student signs in with another account.
 */
export function StaffShell() {
  const account = useAccount();
  const route = useRoute();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PasswordPrompts />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[var(--surface)] focus:p-2">
        Skip to content
      </a>
      <header data-top-bar className="no-print safe-x sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] bg-[var(--surface)] py-1 pt-[max(0.25rem,env(safe-area-inset-top))]">
        <span className="flex min-h-[var(--tap)] items-center gap-2">
          <img src="/favicon.svg" alt="" width="28" height="28" className="shrink-0" />
          <span className="text-lg font-bold" lang="bn">
            রুটিন
          </span>
          <span className="small muted">staff console</span>
        </span>
        {/* Hidden on phones so the bar stays one row: a taller bar would cover focused fields when they scroll into view. */}
        <span className="small muted ml-auto truncate-safe min-w-0 max-sm:hidden">{account.user?.email}</span>
        <button
          type="button"
          className="btn max-sm:ml-auto"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            // Staff sessions never sync, so nothing on this device belongs to this account: keep it as it is.
            void account
              .signOut(false)
              .then(() => toast('Signed out of the staff console.'))
              .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false));
          }}
        >
          <Icon icon={LogOut} size={18} /> Sign out
        </button>
      </header>
      <main id="main" tabIndex={-1} className="safe-x mx-auto w-full max-w-[72rem] min-w-0 py-[var(--space)] pb-24">
        <SiteNotice />
        {route === 'privacy' ? (
          <>
            <a href="#/admin" className="btn mb-4">
              Back to the staff console
            </a>
            <PrivacyView />
          </>
        ) : (
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <AdminView />
          </Suspense>
        )}
        <p className="small muted mt-8">
          Staff accounts are kept apart from student accounts. To plan your own trimester, sign out and sign in with your student account. ·{' '}
          <a href="#/privacy" className="underline">
            Privacy
          </a>
        </p>
      </main>
    </>
  );
}
