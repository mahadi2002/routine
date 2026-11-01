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
-- No insert or update: the token always comes from the database, through renew_calendar_feed().
grant select, delete on public.calendar_feeds to authenticated;

create policy "calendar feeds: read own" on public.calendar_feeds
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "calendar feeds: delete own" on public.calendar_feeds
  for delete to authenticated
  using ((select auth.uid()) = user_id);

/* Creates the caller's link, or replaces it in one step (the old token stops working at once). */
create function public.renew_calendar_feed()
returns text
language sql
security definer
set search_path = ''
as $$
  insert into public.calendar_feeds (user_id) values ((select auth.uid()))
  on conflict (user_id) do update set token = excluded.token, created_at = now()
  returning token;
$$;

revoke all on function public.renew_calendar_feed() from public, anon;
grant execute on function public.renew_calendar_feed() to authenticated;
