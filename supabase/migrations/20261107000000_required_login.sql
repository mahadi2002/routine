-- Required login (update 1), on the server: an account's planner data can only be written once it has finished
-- setup (username, programme, intake). Reading stays allowed, so a half-set-up account still sees its own rows.
-- Signed-out requests were already refused everywhere except the public calendars (institutions, terms and
-- published calendar versions), which stay public: they are UIU's own published information.

create function private.setup_done()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.setup_complete from public.profiles p where p.user_id = (select auth.uid())), false)
$$;

alter policy "records: insert own" on public.records
  with check ((select auth.uid()) = user_id and (select private.setup_done()));

alter policy "records: update own" on public.records
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (select private.setup_done()));

/* The calendar feed link reads planner data: only for accounts that finished setup. */
create or replace function public.renew_calendar_feed()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  t text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.setup_done() then raise exception 'Finish setting up your account first.' using errcode = '42501'; end if;
  insert into public.calendar_feeds (user_id) values (me)
  on conflict (user_id) do update set token = excluded.token, created_at = now()
  returning token into t;
  return t;
end;
$$;
