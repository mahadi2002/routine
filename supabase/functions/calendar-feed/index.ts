// Serves a student's routine as a subscribable calendar (.ics). Calendar apps can't sign in, so the link carries a
// secret token from public.calendar_feeds instead; the student can replace it in Settings to cut off an old link.
// Deployed with verify_jwt = false. Rebuild feed.bundle.js with `node scripts/build-feed.mjs` after engine changes.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { BUNDLED, buildFeed, CALENDAR_COLUMNS, feedTrimester, rowToCalendar } from './feed.bundle.js';

const TOKEN = /^[0-9a-f]{64}$/;
const TABLES = ['courses', 'assessments', 'events', 'tasks', 'taskLogs', 'categories', 'settings'];
const DEFAULT_TRIMESTER = BUNDLED[0].trimester.id;
const NAMES = new Map(BUNDLED.map((f) => [f.trimester.id, f.trimester.name]));
const FEED_HEADERS = {
  'Content-Type': 'text/calendar; charset=utf-8',
  'Content-Disposition': 'inline; filename="routine.ics"',
  // Calendar apps poll; a short cache keeps repeat polls cheap without showing stale changes for long.
  'Cache-Control': 'private, max-age=900',
};
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!TOKEN.test(token)) return new Response('Not found', { status: 404 });
  const { data: feed, error: feedError } = await admin.from('calendar_feeds').select('user_id').eq('token', token).maybeSingle();
  if (feedError) return new Response('Try again later', { status: 503 });
  if (!feed) return new Response('Not found', { status: 404 });

  // Encrypted data: the server can't read the student's records, so their app uploads the feed it built.
  const { data: uploaded } = await admin.storage.from('calendar-feeds').download(`${feed.user_id}/feed.ics`);
  if (uploaded) return new Response(req.method === 'HEAD' ? null : await uploaded.text(), { headers: FEED_HEADERS });

  // PostgREST returns at most 1000 rows per request: page through the student's records.
  const records: { tbl: string; data: unknown }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from('records')
      .select('tbl,data')
      .eq('user_id', feed.user_id)
      .eq('deleted', false)
      .in('tbl', TABLES)
      .order('tbl')
      .order('id')
      .range(from, from + 999);
    if (error) return new Response('Try again later', { status: 503 });
    // Sealed (encrypted) bodies can't be read here; only data still saved in the old, plain form builds a feed.
    records.push(...data.filter((r) => !(r.data && (r.data as { e?: number }).e === 1)));
    if (data.length < 1000) break;
  }

  const trimesterId = feedTrimester(records, DEFAULT_TRIMESTER);
  const { data: rows } = await admin
    .from('calendar_versions')
    .select(CALENDAR_COLUMNS)
    .eq('trimester_id', trimesterId)
    .eq('status', 'published')
    .order('version', { ascending: false })
    .limit(1);
  const calendars = [...BUNDLED.map((f) => f.version), ...(rows ?? []).map((r) => rowToCalendar(r))];
  let ics: string;
  try {
    ics = buildFeed({ records, calendars, defaultTrimesterId: DEFAULT_TRIMESTER, trimesterName: (id) => NAMES.get(id) });
  } catch (e) {
    console.error('calendar-feed: build failed', e);
    return new Response('Try again later', { status: 500 });
  }
  return new Response(req.method === 'HEAD' ? null : ics, { headers: FEED_HEADERS });
});
