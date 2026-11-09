import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { staffOverview, type Overview } from '../../sync/staffAdmin';

export type ConsoleSection = 'overview' | 'academic' | 'inbox' | 'content' | 'people' | 'email' | 'site' | 'audit';

interface Item {
  key: keyof Overview;
  label: (n: number) => string;
  go: ConsoleSection;
  /** The part of the section to open, e.g. Student accounts under People. */
  part?: string;
  /** Where Open goes, for screen readers: "Open the inbox". */
  where: string;
  /** Shown as needing attention when above zero. */
  urgent?: boolean;
}

const ITEMS: Item[] = [
  { key: 'removal_requests', label: (n) => `${n} removal ${n === 1 ? 'request' : 'requests'} waiting for you`, go: 'people', part: 'accounts', where: 'removal requests', urgent: true },
  { key: 'data_requests_due', label: (n) => `${n} data ${n === 1 ? 'request' : 'requests'} due within a week`, go: 'people', part: 'data', where: 'data requests', urgent: true },
  { key: 'data_requests_open', label: (n) => `${n} open data ${n === 1 ? 'request' : 'requests'}`, go: 'people', part: 'data', where: 'data requests' },
  { key: 'removals_scheduled', label: (n) => `${n} ${n === 1 ? 'account' : 'accounts'} being removed`, go: 'people', part: 'accounts', where: 'student accounts' },
  { key: 'reports_new', label: (n) => `${n} new ${n === 1 ? 'report' : 'reports'} not handled yet`, go: 'inbox', where: 'the inbox', urgent: true },
  { key: 'reports_open', label: (n) => `${n} open ${n === 1 ? 'report' : 'reports'} in all`, go: 'inbox', where: 'the inbox' },
  { key: 'calendar_drafts', label: (n) => `${n} calendar ${n === 1 ? 'draft' : 'drafts'} in progress or waiting for approval`, go: 'academic', where: 'calendars', urgent: true },
  { key: 'catalog_drafts', label: (n) => `${n} programme and course ${n === 1 ? 'draft' : 'drafts'} not published`, go: 'academic', where: 'programmes and courses' },
  { key: 'announcements_live', label: (n) => `${n} ${n === 1 ? 'announcement' : 'announcements'} showing to students now`, go: 'content', where: 'announcements' },
  { key: 'accounts_this_week', label: (n) => `${n} new ${n === 1 ? 'account' : 'accounts'} this week`, go: 'people', part: 'accounts', where: 'student accounts' },
  { key: 'setup_unfinished', label: (n) => `${n} ${n === 1 ? 'account hasn’t' : 'accounts haven’t'} finished setting up`, go: 'people', part: 'accounts', where: 'student accounts' },
  { key: 'accounts', label: (n) => `${n} ${n === 1 ? 'account' : 'accounts'} in all, staff included`, go: 'people', part: 'accounts', where: 'student accounts' },
];

/** Staff console › Overview: what needs attention, counted for the areas this staff member works on. */
export function OverviewPanel({ client, onGo }: { client: SupabaseClient; onGo: (s: ConsoleSection, part?: string) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const load = () => void staffOverview(client).then(setData, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    load();
    const again = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [client]);

  const shown = data ? ITEMS.filter((i) => typeof data[i.key] === 'number') : [];
  const attention = shown.filter((i) => i.urgent && (data?.[i.key] ?? 0) > 0);
  return (
    <section aria-labelledby="overview-h" className="card pad flex min-w-0 flex-col gap-3">
      <h2 id="overview-h" className="h2">
        Overview
      </h2>
      {error ? (
        <p role="alert" className="text-[var(--danger)]">
          {error}
        </p>
      ) : !data ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <p className="font-semibold">{attention.length ? 'Needs attention' : 'Nothing is waiting on you.'}</p>
          <ul className="flex flex-col gap-2" data-testid="overview">
            {shown.map((i) => {
              const n = data[i.key] ?? 0;
              return (
                <li key={i.key} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                  <span className={`min-w-0 flex-1 basis-56 wrap-safe ${i.urgent && n > 0 ? 'font-semibold' : ''}`}>
                    {i.urgent && n > 0 && <span className="sr-only">Needs attention: </span>}
                    {i.label(n)}
                  </span>
                  <button type="button" className="btn" aria-label={`Open ${i.where}`} onClick={() => onGo(i.go, i.part)}>
                    Open
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
