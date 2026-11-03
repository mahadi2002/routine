-- End-to-end encrypted planner data (update 2). Each account has one data key, made on the student's device. The
-- server keeps it only wrapped (locked): with the account password and with a recovery code the student saved. Record
-- bodies arrive sealed ({"e":1,"iv":…,"ct":…}); once an account has a key, the server refuses unsealed bodies from it.

create table public.data_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- {kdf, iterations, salt, iv, key}; null when the account has no password (Google or email-link sign-in).
  by_password jsonb,
  by_recovery jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wrapped_shape check (
    by_recovery ?& array['kdf', 'iterations', 'salt', 'iv', 'key']
    and (by_password is null or by_password ?& array['kdf', 'iterations', 'salt', 'iv', 'key'])
  )
);
alter table public.data_keys enable row level security;
create policy "data keys: read own" on public.data_keys for select to authenticated using ((select auth.uid()) = user_id);
create policy "data keys: make own" on public.data_keys for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "data keys: rewrap own" on public.data_keys for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.data_keys to authenticated;

create function private.has_data_key()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.data_keys k where k.user_id = (select auth.uid()))
$$;

/* A record body the server may store for this account: a tombstone, a sealed body, or (before the account has a
   key, while it moves over) a plain one. */
create function private.body_allowed(body jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select body is null or (body ->> 'e' = '1' and body ? 'iv' and body ? 'ct') or not (select private.has_data_key())
$$;

alter policy "records: insert own" on public.records
  with check ((select auth.uid()) = user_id and (select private.setup_done()) and private.body_allowed(data));

alter policy "records: update own" on public.records
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (select private.setup_done()) and private.body_allowed(data));

-- Before any student's data is re-saved sealed: a copy of every record as it is now, for a rollback. It holds the
-- plain data that is already on the server today, readable only by the database owner, and is dropped once every
-- active account has moved over (see docs/DECISIONS.md).
create table private.records_before_encryption as select * from public.records;

-- The calendar feed: the server can't read sealed records, so the student's app builds the .ics and uploads it to their
-- own folder here; the calendar-feed function serves it to whoever holds the secret link. Only the owner writes it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calendar-feeds', 'calendar-feeds', false, 2097152, array['text/calendar'])
on conflict (id) do nothing;

create policy "calendar feed files: owner reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'calendar-feeds' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "calendar feed files: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'calendar-feeds' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "calendar feed files: owner replaces" on storage.objects
  for update to authenticated
  using (bucket_id = 'calendar-feeds' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'calendar-feeds' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "calendar feed files: owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'calendar-feeds' and (storage.foldername(name))[1] = (select auth.uid())::text);
