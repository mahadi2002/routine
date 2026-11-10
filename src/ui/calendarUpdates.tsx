import { Megaphone, TriangleAlert } from 'lucide-react';
import { Icon } from './icons';
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { latestCalendar, setSetting } from '../db/repo';
import { calendarUpdate } from '../engine/calendarDiff';
import { formatDate } from '../engine/dates';
import type { Profile } from '../engine/profile';
import { nextTermId, shouldMoveOn, trimesterFor } from '../engine/rollover';
import { refreshCalendar, seenKey, supabaseCalendarSource } from '../sync/calendars';
import { accountsConfigured, getClient } from './account';
import { Dialog, useToast } from './components';
import { useData } from './data';

const EVERY = 6 * 3_600_000;

/** Fetches newer published calendar versions (signed in or not): on start, reconnect, tab focus and every 6 hours. */
export function useCalendarRefresh() {
  const { db, calendar } = useData();
  const trimesterId = calendar.trimesterId;
  useEffect(() => {
    if (!accountsConfigured) return;
    const run = () => {
      if (!navigator.onLine) return;
      // This term's calendar, and the next term's as soon as UIU publishes it (for moving on when this one ends).
      const next = nextTermId(trimesterId);
      void getClient()
        .then((c) => Promise.all([trimesterId, ...(next ? [next] : [])].map((id) => refreshCalendar(db, supabaseCalendarSource(c), id))))
        .catch(() => {}); // offline or server down: keep using the local copy
    };
    run();
    const onVisible = () => document.visibilityState === 'visible' && run();
    addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    const id = setInterval(run, EVERY);
    return () => {
      removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(id);
    };
  }, [db, trimesterId]);
}

/**
 * When this term is over and the next term's calendar has arrived, the student moves on to it: a new term with its
 * own courses, while last term's grades stay in the degree record. Waits for the end-of-term check-in, or until a week
 * before the next term's classes.
 */
export function useTermRollover() {
  const { db, calendar, today } = useData();
  const toast = useToast();
  const nextId = nextTermId(calendar.trimesterId);
  const state = useLiveQuery(async () => {
    if (!nextId) return null;
    const [next, checkin] = await Promise.all([latestCalendar(db, nextId), db.settings.get(`termCheckin:${calendar.trimesterId}`)]);
    return { next, checkedIn: !!checkin };
  }, [db, nextId, calendar.trimesterId]);
  useEffect(() => {
    if (!nextId || !state || !shouldMoveOn(calendar, state.next, today, state.checkedIn)) return;
    const t = trimesterFor(nextId);
    void db
      .transaction('rw', [db.trimesters, db.settings], async () => {
        if (t && !(await db.trimesters.get(nextId))) await db.trimesters.put(t);
        const profile = (await db.settings.get('profile'))?.value as Profile | undefined;
        if (profile?.termNumber) await setSetting(db, 'profile', { ...profile, termNumber: profile.termNumber + 1 });
        await setSetting(db, 'activeTrimester', nextId);
      })
      .then(() => toast(`Welcome to ${t?.name ?? 'your next term'}. Add this term's courses to get your routine.`))
      .catch(() => {});
  }, [db, nextId, state, calendar, today, toast]);
}

/** "Calendar updated: what changed" banner and details. */
export function CalendarNotice() {
  const data = useData();
  const [open, setOpen] = useState(false);
  const { calendar, seenCalendarVersion: seen } = data;

  // First run on a device: nothing to announce.
  useEffect(() => {
    if (seen === undefined) void setSetting(data.db, seenKey(calendar.trimesterId), calendar.version);
  }, [seen, data.db, calendar.trimesterId, calendar.version]);

  const update = useMemo(() => {
    if (seen === undefined || calendar.version <= seen) return null;
    const previous = data.calendarHistory.find((v) => v.version <= seen) ?? data.calendarHistory.find((v) => v.version < calendar.version);
    if (!previous) return null;
    return calendarUpdate(previous, calendar, data.courses, data.assessments);
  }, [seen, calendar, data.calendarHistory, data.courses, data.assessments]);

  if (!update) return null;
  const dismiss = () => {
    setOpen(false);
    void setSetting(data.db, seenKey(calendar.trimesterId), calendar.version);
  };
  const mine = update.classes.reduce((n, c) => n + c.added.length + c.removed.length, 0);

  return (
    <>
      <div role="status" className="no-print mb-[var(--space)] flex flex-wrap items-center gap-2 rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-3">
        <Icon icon={Megaphone} size={22} />
        <p className="min-w-0 flex-1 basis-48">
          <strong>Calendar updated</strong> (version {update.to}): {update.changes.length} change{update.changes.length === 1 ? '' : 's'}
          {mine ? `, ${mine} of your classes affected` : ''}
          {update.newConflicts.length ? `, ${update.newConflicts.length} new warning${update.newConflicts.length === 1 ? '' : 's'}` : ''}.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          See what changed
        </button>
        <button type="button" className="btn" onClick={dismiss}>
          Dismiss
        </button>
      </div>
      {open && (
        <Dialog
          title={`Calendar updated: what changed (v${update.from} → v${update.to})`}
          onClose={() => setOpen(false)}
          footer={
            <button type="button" className="btn btn-primary" onClick={dismiss}>
              Got it
            </button>
          }
        >
          {update.newConflicts.length > 0 && (
            <section aria-label="New warnings" className="flex flex-col gap-2">
              {update.newConflicts.map((c) => (
                <p key={c.id} role="alert" className="wrap-safe rounded-lg bg-[var(--warn-bg)] p-2 text-[var(--warn-text)]">
                  <Icon icon={TriangleAlert} size={16} className="mr-1 inline align-[-3px]" /> {c.message}
                </p>
              ))}
            </section>
          )}
          {update.classes.length > 0 && (
            <section aria-labelledby="cu-classes">
              <h3 id="cu-classes" className="label">
                Your classes
              </h3>
              <ul className="flex flex-col gap-1">
                {update.classes.map((c) => {
                  const course = data.courseById.get(c.courseId);
                  return (
                    <li key={c.courseId} className="wrap-safe">
                      <strong>{course?.code}</strong>
                      {c.removed.length > 0 && ` · no class on ${c.removed.map((d) => formatDate(d, { weekday: true })).join(', ')}`}
                      {c.added.length > 0 && ` · new class on ${c.added.map((d) => formatDate(d, { weekday: true })).join(', ')}`}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <section aria-labelledby="cu-rules">
            <h3 id="cu-rules" className="label">
              Official calendar
            </h3>
            <ul className="flex flex-col gap-1">
              {update.changes.map((c) => (
                <li key={`${c.what}-${c.id}`} className="wrap-safe">
                  <span className="small font-bold uppercase">{c.kind}</span> {c.text}
                </li>
              ))}
            </ul>
          </section>
          <p className="small muted">Your attendance, notes and assessments are kept; only class dates were rebuilt.</p>
        </Dialog>
      )}
    </>
  );
}
