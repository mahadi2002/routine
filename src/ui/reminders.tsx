import { useLiveQuery } from 'dexie-react-hooks';
import { setSetting } from '../db/repo';
import { REMINDER_CHOICES, REMINDER_KIND_LABEL, reminderLabel, reminderPrefs, type ReminderKind, type ReminderPrefs } from '../engine/reminders';
import { useData } from './data';

const KEY = 'reminders';

/** The student's reminder choices (synced like other settings). */
export function useReminders(): ReminderPrefs {
  const data = useData();
  return useLiveQuery(async () => reminderPrefs((await data.db.settings.get(KEY))?.value), [data.db]) ?? reminderPrefs(undefined);
}

/** Settings › Reminders: which alerts calendar apps show for each kind of item. */
export function RemindersSection({ children }: { children?: React.ReactNode }) {
  const data = useData();
  const prefs = useReminders();
  const toggle = (kind: ReminderKind, m: number) => {
    const on = prefs[kind].includes(m);
    void setSetting(data.db, KEY, { ...prefs, [kind]: on ? prefs[kind].filter((x) => x !== m) : [...prefs[kind], m] });
  };
  return (
    <section className="card pad flex flex-col gap-3" aria-labelledby="s-reminders">
      <h2 id="s-reminders" className="h2">
        Reminders
      </h2>
      <p className="small muted">
        Alerts for your calendar app, in the .ics download and the calendar link. Apple Calendar and Outlook show them; Google Calendar uses its own
        reminder settings.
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
      {children}
    </section>
  );
}
