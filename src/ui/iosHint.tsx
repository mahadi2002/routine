import { Share, SquarePlus, X } from 'lucide-react';
import { useState } from 'react';
import { platformInfo } from '../lib/platform';
import { useAccount } from './account';
import { Icon } from './icons';

const KEY = 'routine-ios-hint-dismissed';

/**
 * Today › on iPhone and iPad in Safari (not from the Home Screen): why and how to add রুটিন to the Home Screen.
 * There, Safari can clear a site's stored data after about a week without a visit, and notifications only work from
 * the Home Screen. Dismissed for good on this device.
 */
export function IosHomeScreenHint() {
  const account = useAccount();
  const p = platformInfo();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  if (!p.ios || p.standalone || hidden || !account.user) return null;
  const close = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Hidden for this visit only.
    }
  };
  return (
    <section aria-labelledby="ios-hint-h" className="card pad flex min-w-0 gap-3">
      <div className="min-w-0 flex-1">
        <h2 id="ios-hint-h" className="h2">
          Add রুটিন to your Home Screen
        </h2>
        <p className="small wrap-safe mt-1">
          On iPhone, Safari can clear a website’s data if you don’t visit for a week, and notifications only work from the Home Screen. Tap{' '}
          <Icon icon={Share} size={16} className="inline align-[-2px]" aria-label="Share" /> Share, then <Icon icon={SquarePlus} size={16} className="inline align-[-2px]" />{' '}
          <strong>Add to Home Screen</strong>, and open রুটিন from there.
        </p>
      </div>
      <button type="button" className="btn btn-ghost shrink-0 self-start" aria-label="Don’t show this again" onClick={close}>
        <Icon icon={X} />
      </button>
    </section>
  );
}
