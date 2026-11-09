import type { SupabaseClient } from '@supabase/supabase-js';
import type { RoutineDB } from '../db/db';
import { DEFAULT_TRIMESTER_ID } from '../db/repo';
import { buildFeed, type FeedRecord } from '../export/feed';
import { hashRecord } from './sync';

/**
 * With end-to-end encryption the server can't read a student's records, so it can't build their calendar feed. The
 * app builds it instead, from the data on this device, and uploads the .ics to the student's private folder in the
 * `calendar-feeds` bucket; the feed function serves that file to the calendar app holding the secret link. Only for
 * students who turned the link on. No React or DOM.
 */
const TABLES = ['courses', 'assessments', 'events', 'tasks', 'taskLogs', 'categories', 'settings'] as const;

/** The .ics for this device's data, the same as the feed function would build. */
export async function buildLocalFeed(db: RoutineDB, now = new Date()): Promise<string> {
  const records: FeedRecord[] = [];
  for (const tbl of TABLES) for (const data of await db.table(tbl).toArray()) records.push({ tbl, data });
  const calendars = await db.calendarVersions.toArray();
  const names = new Map((await db.trimesters.toArray()).map((t) => [t.id, t.name]));
  return buildFeed({ records, calendars, defaultTrimesterId: DEFAULT_TRIMESTER_ID, trimesterName: (id) => names.get(id), now });
}

let lastUploaded = '';

/** Uploads the feed when the student has a link and it changed since the last upload from this visit. */
export async function uploadFeedIfOn(client: SupabaseClient, db: RoutineDB, userId: string): Promise<'off' | 'same' | 'uploaded'> {
  const { data: link, error } = await client.from('calendar_feeds').select('user_id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!link) return 'off';
  const ics = await buildLocalFeed(db);
  // DTSTAMP is the time the file was built, so it differs every time; only a real change should upload.
  const hash = `${userId}:${hashRecord(ics.replace(/^DTSTAMP:.*$/gm, ''))}`;
  if (hash === lastUploaded) return 'same';
  const { error: upError } = await client.storage
    .from('calendar-feeds')
    .upload(`${userId}/feed.ics`, new Blob([ics], { type: 'text/calendar' }), { upsert: true, contentType: 'text/calendar', cacheControl: '300' });
  if (upError) throw new Error(upError.message);
  lastUploaded = hash;
  return 'uploaded';
}
