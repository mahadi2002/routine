import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarPlus, Copy, RefreshCw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { setSetting } from '../db/repo';
import { REMINDER_CHOICES, REMINDER_KIND_LABEL, reminderLabel, reminderPrefs, type ReminderKind, type ReminderPrefs } from '../engine/reminders';
import { accountsConfigured, getClient, useAccount } from './account';
import { Fold, useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';
import { PushControl } from './push';

const KEY = 'reminders';

/** The student's reminder choices (synced like other settings). */
export function useReminders(): ReminderPrefs {
  const data = useData();
  return useLiveQuery(async () => reminderPrefs((await data.db.settings.get(KEY))?.value), [data.db]) ?? reminderPrefs(undefined);
}

/** Settings › Reminders: which alerts calendar apps show for each kind of item. */
export function RemindersSection({ children }: { children?: ReactNode }) {
  const data = useData();
  const prefs = useReminders();
  const toggle = (kind: ReminderKind, m: number) => {
    const on = prefs[kind].includes(m);
    void setSetting(data.db, KEY, { ...prefs, [kind]: on ? prefs[kind].filter((x) => x !== m) : [...prefs[kind], m] });
  };
  return (
    <Fold id="s-reminders" title="Reminders" summary="Phone notifications, alerts for your calendar app, and the calendar link.">
      <p className="small muted">
        Alerts for your calendar app, in the .ics download and the calendar link. Items without a time alert at 8 PM the evening before (for a day or
        more) or 8 AM on the day. Apple Calendar and Outlook show them; Google Calendar uses its own reminder settings.
      </p>
      {(Object.keys(REMINDER_CHOICES) as ReminderKind[]).map((kind) => (
        <div key={kind} role="group" aria-labelledby={`rem-${kind}`} className="flex min-w-0 flex-col gap-1.5 border-t border-[var(--rule)] pt-2">
          <p id={`rem-${kind}`} className="font-semibold">
            {REMINDER_KIND_LABEL[kind]}
            {!prefs[kind].length && <span className="small muted font-normal"> · off</span>}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {REMINDER_CHOICES[kind].map((m) => (
              <button key={m} type="button" className={`chip ${prefs[kind].includes(m) ? 'is-on' : ''}`} aria-pressed={prefs[kind].includes(m)} onClick={() => toggle(kind, m)}>
                {reminderLabel(m)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <PushControl />
      <FeedLink />
      {children}
    </Fold>
  );
}

const FEED_URL = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/calendar-feed`;

/** A secret, subscribable calendar link (webcal), served from the student's synced data with these reminders. */
function FeedLink() {
  const account = useAccount();
  const toast = useToast();
  const userId = account.user?.id;
  // undefined while loading, null when the student has no link yet.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    getClient()
      .then((c) => c.from('calendar_feeds').select('token').maybeSingle())
      .then(
        ({ data, error }) => live && setToken(error ? null : ((data?.token as string | undefined) ?? null)),
        () => live && setToken(null),
      );
    return () => {
      live = false;
    };
  }, [userId]);

  if (!accountsConfigured) return null;
  const heading = (
    <h3 id="s-feed" className="font-semibold">
      Calendar link
    </h3>
  );
  if (!userId)
    return (
      <div className="flex flex-col gap-1 border-t border-[var(--rule)] pt-2">
        {heading}
        <p className="small muted">Sign in to get a link your calendar app follows, so new tasks and moved classes show up on their own.</p>
      </div>
    );

  const make = async (replace: boolean) => {
    setBusy(true);
    try {
      const { data, error } = await (await getClient()).rpc('renew_calendar_feed');
      if (error) throw new Error(error.message);
      setToken(data as string);
      // The app builds the feed itself (the server can't read encrypted data): upload it now.
      account.syncNow();
      toast(replace ? 'New link ready. The old one has stopped working.' : 'Calendar link ready');
    } catch (e) {
      toast(`Couldn't make the link: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const url = token ? `${FEED_URL}?token=${token}` : '';
  const webcal = url.replace(/^https?:/, 'webcal:');
  return (
    <div role="group" aria-labelledby="s-feed" className="flex min-w-0 flex-col gap-2 border-t border-[var(--rule)] pt-2">
      {heading}
      <p className="small muted">
        Subscribe once and your calendar app keeps up: classes, CTs, tasks and university dates, with the reminders above. Changes show after they sync and
        your calendar app next checks, usually within a few hours. Anyone with the link can see your routine, so keep it to yourself.
      </p>
      {token === undefined ? (
        <p className="small muted">Checking for your link…</p>
      ) : token === null ? (
        <button type="button" className="btn btn-primary self-start" disabled={busy} onClick={() => void make(false)}>
          <Icon icon={CalendarPlus} /> Get a calendar link
        </button>
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-1">
            <input className="input min-w-0 flex-1 font-mono text-sm" readOnly value={url} aria-label="Calendar link" onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className="btn min-w-[var(--tap)] px-2"
              aria-label="Copy calendar link"
              title="Copy calendar link"
              onClick={() => void navigator.clipboard.writeText(url).then(() => toast('Calendar link copied'), () => toast("Couldn't copy. Select the link and copy it."))}
            >
              <Icon icon={Copy} size={18} />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a className="btn btn-primary" href={webcal}>
              <Icon icon={CalendarPlus} /> Open in calendar app
            </a>
            <a className="btn" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener noreferrer">
              Add to Google Calendar
            </a>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => confirm('Make a new link? The current one stops working, so calendars using it stop updating.') && void make(true)}
            >
              <Icon icon={RefreshCw} /> Replace link
            </button>
          </div>
        </>
      )}
    </div>
  );
}
