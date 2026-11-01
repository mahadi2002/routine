/*
  Subscribable calendar link. Each student may have one secret token; the calendar-feed Edge Function
  (service role) looks it up and serves their synced routine as .ics. Anyone holding the link can read
  that calendar, so the student can replace the token (delete + insert) at any time.
*/
create table public.calendar_feeds (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- 64 hex characters from two random UUIDs (244 random bits); gen_random_uuid needs no extension.
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now()
);

alter table public.calendar_feeds enable row level security;

revoke all on public.calendar_feeds from anon, authenticated;
grant select, insert, delete on public.calendar_feeds to authenticated;

create policy "calendar feeds: read own" on public.calendar_feeds
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "calendar feeds: create own" on public.calendar_feeds
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "calendar feeds: delete own" on public.calendar_feeds
  for delete to authenticated
  using ((select auth.uid()) = user_id);
