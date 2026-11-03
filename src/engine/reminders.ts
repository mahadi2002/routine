/**
 * Reminder preferences for calendar exports and the subscribed feed. Pure: no UI or storage imports.
 * A reminder is a number of minutes before the item starts. Items without a time (all-day) get one alert instead:
 * at 8 PM the evening before for a reminder of a day (n evenings before for n days), otherwise the morning of the day (8 AM).
 */

/** 'deadline': official dates with a cost if missed (advising, registration, drop, withdrawal, payment). */
export type ReminderKind = 'class' | 'assessment' | 'task' | 'event' | 'deadline' | 'official';
export type ReminderPrefs = Record<ReminderKind, number[]>;

export const DEFAULT_REMINDERS: ReminderPrefs = { class: [15], assessment: [1440, 60], task: [60], event: [60], deadline: [4320, 1440, 0], official: [] };

export const REMINDER_CHOICES: Record<ReminderKind, readonly number[]> = {
  class: [10, 15, 30, 60],
  assessment: [1440, 180, 60],
  task: [1440, 60, 0],
  event: [1440, 60, 15, 0],
  deadline: [4320, 1440, 0],
  official: [1440, 0],
};

export const REMINDER_KIND_LABEL: Record<ReminderKind, string> = {
  class: 'Classes',
  assessment: 'CTs, exams and hand-ins',
  task: 'Tasks',
  event: 'Your events',
  deadline: 'University deadlines (advising, drop, payment)',
  official: 'Other university dates',
};

/** "15 min before", "1 hour before", "1 day before", "At the time". */
export function reminderLabel(minutes: number): string {
  if (minutes === 0) return 'At the time';
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'} before`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'} before`;
  return `${minutes} min before`;
}

/** RFC 5545 TRIGGER values for one item, relative to its start. Duplicates are dropped. */
export function triggers(minutes: readonly number[], allDay: boolean): string[] {
  const out = minutes.map((m) => {
    // All-day: 8 PM the evening before for one day; earlier days at 8 PM too; the morning itself otherwise.
    if (allDay) return m >= 2880 ? `-P${Math.floor(m / 1440) - 1}DT4H` : m >= 1440 ? '-PT4H' : 'PT8H';
    if (m === 0) return 'PT0M';
    if (m % 1440 === 0) return `-P${m / 1440}D`;
    if (m % 60 === 0) return `-PT${m / 60}H`;
    return `-PT${m}M`;
  });
  return [...new Set(out)];
}

/** Reads a stored setting, keeping only known choices; anything missing falls back to the default. */
export function reminderPrefs(saved: unknown): ReminderPrefs {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<ReminderKind, unknown>>;
  const out = { ...DEFAULT_REMINDERS };
  for (const k of Object.keys(REMINDER_CHOICES) as ReminderKind[]) {
    const v = s[k];
    if (Array.isArray(v)) out[k] = v.filter((m): m is number => REMINDER_CHOICES[k].includes(m as number)).sort((a, b) => b - a);
  }
  return out;
}
