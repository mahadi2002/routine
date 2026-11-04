import { BellRing } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays } from '../engine/dates';
import { planPush } from '../engine/pushPlan';
import { pushSupport, savedPush, schedulePush, turnOffPush, turnOnPush } from '../sync/push';
import { getClient, useAccount } from './account';
import { useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';
import { useReminders } from './reminders';
import { useSite } from './site';
import { useItems } from './views/shared';

const DAYS = 7;
/** When the schedule was last sent and what it held, so an unchanged week isn't re-sent on every change. */
const LAST = 'routine-push-last';

/**
 * Keeps this device's next week of notifications scheduled while the app is open: after changes (a moment later),
 * and at least every 12 hours so the week ahead stays filled. Renders nothing.
 */
export function PushScheduler() {
  const account = useAccount();
  const data = useData();
  const prefs = useReminders();
  const uid = account.user?.id;
  // Off (staff console › Site › Feature switches): nothing new is scheduled; already-sent ones still arrive.
  const switchedOn = useSite().features.push;
  const active = switchedOn && account.configured && !!uid && account.student && account.keyState === 'ready' && !!savedPush(uid);
  const items = useItems(data.today, addDays(data.today, DAYS));
  const [tick, setTick] = useState(0);
  const notes = useMemo(() => (active ? planPush(items, data.courses, prefs, Date.now(), Date.now() + DAYS * 86_400_000) : []), [active, items, data.courses, prefs, tick]);
  const running = useRef(false);

  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && setTick((t) => t + 1);
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, []);

  useEffect(() => {
    if (!active || !uid) return;
    const sig = JSON.stringify(notes.map((n) => [n.sendAt, n.title, n.body]));
    let last: { at: number; sig: string } | null = null;
    try {
      last = JSON.parse(localStorage.getItem(LAST) ?? 'null') as { at: number; sig: string } | null;
    } catch {
      last = null;
    }
    if (last && last.sig === sig && Date.now() - last.at < 12 * 3_600_000) return;
    const timer = setTimeout(() => {
      const s = savedPush(uid);
      if (!s || running.current) return;
      running.current = true;
      void getClient()
        .then((c) => schedulePush(c, s, notes))
        .then(() => localStorage.setItem(LAST, JSON.stringify({ at: Date.now(), sig })))
        // Offline: tried again on the next change or visit.
        .catch(() => {})
        .finally(() => (running.current = false));
    }, 3000);
    return () => clearTimeout(timer);
  }, [active, uid, notes]);
  return null;
}

/** Settings › Reminders › Phone notifications: on or off for this device. */
export function PushControl() {
  const account = useAccount();
  const toast = useToast();
  const uid = account.user?.id;
  const [on, setOn] = useState(() => !!savedPush(uid));
  const [busy, setBusy] = useState(false);
  const support = pushSupport();
  const switchedOn = useSite().features.push;
  if (!switchedOn || !account.configured || !uid || !account.student || support === 'no-key') return null;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const c = await getClient();
      if (on) {
        await turnOffPush(c, uid);
        setOn(false);
        toast('Notifications are off on this device.');
      } else {
        await turnOnPush(c, uid);
        localStorage.removeItem(LAST);
        setOn(true);
        toast('Notifications are on. Reminders follow the choices above.');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5 border-t border-[var(--rule)] pt-2" role="group" aria-labelledby="push-h">
      <p id="push-h" className="font-semibold">
        <Icon icon={BellRing} className="mr-1 inline align-[-3px]" /> Phone notifications
      </p>
      <p className="small muted wrap-safe">
        Reminders for classes, CTs, tasks and deadlines on this device, even when রুটিন is closed, using the choices above. They’re encrypted on this device
        before they’re sent, so the রুটিন server can’t read them.
      </p>
      {support === 'ios-install' ? (
        <p className="small wrap-safe">On iPhone and iPad, add রুটিন to your Home Screen first (Share → Add to Home Screen), then open it from there and turn this on.</p>
      ) : support === 'unsupported' ? (
        <p className="small wrap-safe">This browser can’t show notifications from websites.</p>
      ) : support === 'denied' && !on ? (
        <p className="small wrap-safe">Notifications are blocked for রুটিন. Allow them in your browser’s site settings, then come back here.</p>
      ) : (
        <button type="button" className={`btn self-start ${on ? '' : 'btn-primary'}`} aria-pressed={on} disabled={busy} onClick={() => void toggle()}>
          {on ? 'Turn off on this device' : 'Turn on for this device'}
        </button>
      )}
    </div>
  );
}
