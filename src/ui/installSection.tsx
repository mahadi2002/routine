import { Check, Share, Smartphone, SquarePlus } from 'lucide-react';
import { platformInfo } from '../lib/platform';
import { Fold } from './components';
import { Icon } from './icons';

/**
 * Settings › Install the app. Chrome, Edge and Samsung Internet offer a one-tap install; Safari on iPhone and iPad
 * installs through Share › Add to Home Screen; other browsers through their menu. Installed, it says so.
 */
export function InstallSection({ installPrompt }: { installPrompt: (() => void) | null }) {
  const p = platformInfo();
  return (
    <Fold id="s-install" title="Install the app" summary={p.standalone ? 'Installed on this device.' : 'Put রুটিন on your home screen so it opens like an app and works offline.'}>
      {p.standalone ? (
        <p className="flex items-center gap-2">
          <Icon icon={Check} className="text-[var(--accent)]" /> Installed. রুটিন opens from your home screen and works offline.
        </p>
      ) : (
        <>
          <p className="small muted wrap-safe">
            Put রুটিন on your home screen or desktop: it opens like an app, works offline, and on iPhone keeps your data safe from Safari clearing it.
          </p>
          {installPrompt ? (
            <button type="button" className="btn btn-primary self-start" onClick={installPrompt}>
              <Icon icon={Smartphone} /> Install app
            </button>
          ) : p.ios ? (
            <ol className="flex list-none flex-col">
              <li className="flex min-h-[var(--tap)] items-center gap-2 border-t border-[var(--rule)]">
                <span className="num font-semibold">1</span> Open this page in Safari and tap <Icon icon={Share} size={18} aria-label="Share" /> Share.
              </li>
              <li className="flex min-h-[var(--tap)] items-center gap-2 border-t border-[var(--rule)]">
                <span className="num font-semibold">2</span> Choose <Icon icon={SquarePlus} size={18} /> <strong>Add to Home Screen</strong>, then Add.
              </li>
            </ol>
          ) : (
            <p className="wrap-safe">
              Open your browser's menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. In Chrome or Edge on a computer, the install
              button sits at the right end of the address bar.
            </p>
          )}
        </>
      )}
    </Fold>
  );
}
