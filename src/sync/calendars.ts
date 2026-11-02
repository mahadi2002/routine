import type { SupabaseClient } from '@supabase/supabase-js';
import type { RoutineDB } from '../db/db';
import type { CalendarRule, CalendarVersion, OfficialEvent } from '../engine/types';

/** A row of `public.calendar_versions`. */
export interface CalendarRow {
  id: string;
  /** Who drafted it; read only by the staff screens (see STAFF_COLUMNS). */
  created_by?: string | null;
  trimester_id: string;
  status: 'draft' | 'submitted' | 'published' | 'rejected';
  version: number | null;
  based_on: number | null;
  content: { classesStart: string; classesEnd: string; rules: CalendarRule[]; events: OfficialEvent[]; source?: string };
  note: string | null;
  review_note: string | null;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  published_at: string | null;
}

export const CALENDAR_COLUMNS = 'id,trimester_id,status,version,based_on,content,note,review_note,pdf_path,created_at,updated_at,submitted_at,reviewed_at,published_at';

/** Dhaka date of an ISO timestamp. */
const dhakaDate = (iso: string) => new Date(new Date(iso).getTime() + 6 * 3_600_000).toISOString().slice(0, 10);

export function rowToCalendar(r: CalendarRow, pdfUrl?: string): CalendarVersion {
  if (r.status !== 'published' || r.version === null) throw new Error('Only published versions become calendars');
  return {
    id: `${r.trimester_id}-v${r.version}`,
    trimesterId: r.trimester_id,
    version: r.version,
    publishedAt: dhakaDate(r.published_at ?? r.updated_at),
    source: pdfUrl ?? r.content.source,
    classesStart: r.content.classesStart,
    classesEnd: r.content.classesEnd,
    rules: r.content.rules,
    events: r.content.events,
  };
}

export function contentOf(c: CalendarVersion): CalendarRow['content'] {
  return { classesStart: c.classesStart, classesEnd: c.classesEnd, rules: c.rules, events: c.events, ...(c.source ? { source: c.source } : {}) };
}

/** Where published calendars come from (Supabase in the app, SQL in tests). */
export interface CalendarSource {
  latestPublished(trimesterId: string): Promise<CalendarVersion | null>;
}

export function supabaseCalendarSource(client: SupabaseClient): CalendarSource {
  return {
    async latestPublished(trimesterId) {
      const { data, error } = await client
        .from('calendar_versions')
        .select(CALENDAR_COLUMNS)
        .eq('trimester_id', trimesterId)
        .eq('status', 'published')
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      const row = data as CalendarRow;
      const pdf = row.pdf_path ? client.storage.from('calendar-pdfs').getPublicUrl(row.pdf_path).data.publicUrl : undefined;
      return rowToCalendar(row, pdf);
    },
  };
}

/**
 * Fetches the newest published version and stores it on the device if it is newer than
 * what the device has. Old versions are kept so "what changed" can be shown.
 * Returns the stored version, or null when nothing new arrived.
 */
export async function refreshCalendar(db: RoutineDB, source: CalendarSource, trimesterId: string): Promise<CalendarVersion | null> {
  const latest = await source.latestPublished(trimesterId);
  if (!latest) return null;
  const local = await db.calendarVersions.where('trimesterId').equals(trimesterId).toArray();
  if (local.some((v) => v.version >= latest.version)) return null;
  await db.calendarVersions.put(latest);
  return latest;
}

/** The setting that records which calendar version the student has acknowledged. */
export const seenKey = (trimesterId: string) => `seenCalendar:${trimesterId}`;
