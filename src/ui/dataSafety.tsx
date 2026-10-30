import { Check, Lock, Smartphone } from 'lucide-react';
import { Icon } from './icons';
import { useEffect, useState } from 'react';
import { dataAtRisk, platformInfo, requestPersistentStorage } from '../lib/platform';
import { useAccount } from './account';

const DISMISSED = 'routine-ios-notice-dismissed';

function readDismissed() {
  try {
    return localStorage.getItem(DISMISSED) === '1';
  } catch {
    return false;
  }
}

/** iPhone Safari clears local-only data after 7 days without a visit; say so once, with the fix. */
export function DataSafetyNotice() {
  const account = useAccount();
  const [dismissed, setDismissed] = useState(readDismissed);
  if (dismissed || !dataAtRisk(platformInfo(), !!account.user)) return null;
  return (
    <section aria-label="Keep your data" className="wrap-safe flex flex-col gap-2 rounded-lg bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
      <p>
        <Icon icon={Smartphone} size={16} className="mr-1 inline align-[-3px]" />
        On iPhone and iPad, Safari deletes saved data after 7 days without a visit. To keep your routine, tap{' '}
        <strong>Share</strong> then <strong>Add to Home Screen</strong>, and open রুটিন from there{account.configured ? ', or sign in to sync it' : ''}.
      </p>
      <button
        type="button"
        className="btn self-start"
        onClick={() => {
          try {
            localStorage.setItem(DISMISSED, '1');
          } catch {
            // Private mode: the notice just comes back next time.
          }
          setDismissed(true);
        }}
      >
        Got it
      </button>
    </section>
  );
}

/** Settings → Your data: whether the browser may clear this device's copy, and how to stop it. */
export function StorageStatus() {
  const account = useAccount();
  const p = platformInfo();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted, () => setPersisted(false));
  }, []);
  return (
    <div className="small flex flex-col gap-2">
      <p className="muted">
        {account.user ? 'Your data is on this device and synced to your account.' : 'Your data is stored on this device only. Export a backup to move it or keep it safe.'}
      </p>
      {persisted ? (
        <p>
          <Icon icon={Check} size={16} className="mr-1 inline align-[-3px]" />
          This browser won't clear it to free up space.
        </p>
      ) : persisted === false && !p.ios ? (
        <button type="button" className="btn self-start" onClick={() => void requestPersistentStorage().then(setPersisted)}>
          <Icon icon={Lock} /> Ask the browser to keep it
        </button>
      ) : null}
      {p.ios && !p.standalone && (
        <p className="wrap-safe">
          <Icon icon={Smartphone} size={16} className="mr-1 inline align-[-3px]" />
          On iPhone and iPad: tap <strong>Share</strong> then <strong>Add to Home Screen</strong>. Safari keeps data for home-screen apps; in a normal tab it deletes it after
          7 days without a visit.
        </p>
      )}
    </div>
  );
}
