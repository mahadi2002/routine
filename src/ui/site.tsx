import type { SupabaseClient } from '@supabase/supabase-js';
import { Info, Wrench } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Icon } from './icons';

/**
 * Site settings set by the super admin (staff console › Site): a notice for everyone, maintenance mode (syncing pauses;
 * students keep using the app and their changes sync afterwards), and feature switches. Public to read, so the
 * notice shows before sign-in too. Defaults apply until the server answers, and whenever it can't be reached.
 */
export interface SiteSettings {
  notice: { text: string; starts_at: string | null; ends_at: string | null };
  maintenance: { on: boolean; message: string };
  signups: { paused: boolean };
  features: { push: boolean; feedback_screenshots: boolean; offered_sections: boolean };
}
export const SITE_DEFAULTS: SiteSettings = {
  notice: { text: '', starts_at: null, ends_at: null },
  maintenance: { on: false, message: '' },
  signups: { paused: false },
  features: { push: true, feedback_screenshots: true, offered_sections: true },
};

let current: SiteSettings = SITE_DEFAULTS;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Reads the settings (any visitor may). Unknown or missing keys keep their defaults. */
export async function loadSite(client: SupabaseClient): Promise<void> {
  const { data, error } = await client.from('site_settings').select('key, value');
  if (error || !data) return;
  const next = structuredClone(SITE_DEFAULTS) as unknown as Record<string, Record<string, unknown>>;
  for (const row of data as { key: string; value: Record<string, unknown> }[]) if (row.key in next) next[row.key] = { ...next[row.key], ...row.value };
  current = next as unknown as SiteSettings;
  for (const l of listeners) l();
}

/** For code outside React (the sync loop). */
export const siteNow = () => current;
export const useSite = () => useSyncExternalStore(subscribe, () => current);

/** Whether the notice is showing now: there is text, and now is inside its start and end (either may be open). */
export function noticeShowing(n: SiteSettings['notice'], now = Date.now()): boolean {
  return !!n.text.trim() && (!n.starts_at || Date.parse(n.starts_at) <= now) && (!n.ends_at || Date.parse(n.ends_at) > now);
}

/** The site-wide notice and the maintenance banner, at the top of every page (signed out, student and staff). */
export function SiteNotice() {
  const s = useSite();
  const notice = noticeShowing(s.notice);
  if (!notice && !s.maintenance.on) return null;
  return (
    <div className="mb-[var(--space)] flex min-w-0 flex-col gap-2">
      {s.maintenance.on && (
        <p role="status" className="flex min-w-0 items-start gap-2 rounded-[var(--radius)] bg-[var(--warn-bg)] p-3 text-[var(--warn-text)]">
          <Icon icon={Wrench} className="mt-0.5 shrink-0" />
          <span className="wrap-safe">
            <span className="font-semibold">রুটিন is under maintenance.</span> {s.maintenance.message || 'Syncing is paused for now.'} Your changes are saved on this device and sync when
            it’s over.
          </span>
        </p>
      )}
      {notice && (
        <p role="note" aria-label="Notice from রুটিন" className="flex min-w-0 items-start gap-2 rounded-[var(--radius)] border border-[var(--rule)] bg-[var(--surface)] p-3">
          <Icon icon={Info} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <span className="whitespace-pre-line wrap-safe">{s.notice.text}</span>
        </p>
      )}
    </div>
  );
}
