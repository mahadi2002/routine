-- Accounts (updates 3 and 4): UIU email sign-up, a server-side profile per account (username, programme, intake
-- batch, setup finished), username rules, and the lookups username sign-in needs.

-- ---------------------------------------------------------------------------
-- UIU email addresses only
-- ---------------------------------------------------------------------------

-- Student addresses are <name><last 6 ID digits>@<programme>.uiu.ac.bd, the programme being its degree abbreviation
-- in lowercase. Confirmed on UIU's IT pages: bscse, bsds, bsce. The rest follow the same rule and are marked
-- unconfirmed until an admin checks them. (Faculty use department domains, e.g. cse.uiu.ac.bd; those are UIU
-- addresses but name no programme.)
create table public.programme_email_domains (
  domain text primary key check (domain ~ '^[a-z0-9-]{2,30}$'),
  programme_id text not null check (programme_id ~ '^[a-z0-9-]{2,30}$'),
  confirmed boolean not null default false
);
insert into public.programme_email_domains (domain, programme_id, confirmed) values
  ('bscse', 'cse', true), ('bsds', 'ds', true), ('bsce', 'ce', true),
  ('bba', 'bba', false), ('bseco', 'eco', false), ('bseee', 'eee', false), ('bsseds', 'eds', false),
  ('bssmsj', 'msj', false), ('bpharm', 'pharmacy', false), ('bsbge', 'bge', false), ('mba', 'mba', false),
  ('emba', 'emba', false), ('mseco', 'mseco', false), ('mscse', 'mscse', false), ('mds', 'mds', false),
  ('mihrm', 'mihrm', false);
alter table public.programme_email_domains enable row level security;
create policy "programme email domains: everyone reads" on public.programme_email_domains for select to anon, authenticated using (true);
grant select on public.programme_email_domains to anon, authenticated;

-- Addresses outside UIU that may still have an account: staff accounts the super admin sets up.
create table private.signup_allowlist (
  email text primary key check (email = lower(email)),
  note text,
  added_at timestamptz not null default now()
);

create function private.is_uiu_email(e text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(coalesce(e, '')) ~ '@([a-z0-9-]+\.)*uiu\.ac\.bd$'
$$;

/* New accounts, and email changes, must use a UIU address (or be on the allowlist). Accounts made before this
   rule keep working. Google sign-up goes through the same insert, so it is covered too. */
create function private.guard_account_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.email is distinct from old.email)
     and new.email is not null
     and not private.is_uiu_email(new.email)
     and not exists (select 1 from private.signup_allowlist a where a.email = lower(new.email)) then
    raise exception 'Use your UIU email address (ending in uiu.ac.bd).' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger guard_account_email before insert or update of email on auth.users
  for each row execute function private.guard_account_email();

/* The super admin adds or removes an allowed non-UIU address (for a staff account). */
create function public.signup_allow(target_email text, allowed boolean, why text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin can allow non-UIU addresses.' using errcode = '42501';
  end if;
  if allowed then
    insert into private.signup_allowlist (email, note) values (lower(trim(target_email)), why)
    on conflict (email) do update set note = excluded.note;
  else
    delete from private.signup_allowlist where email = lower(trim(target_email));
  end if;
end;
$$;
revoke execute on function public.signup_allow(text, boolean, text) from public, anon;
grant execute on function public.signup_allow(text, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Stored lowercase, so uniqueness ignores case.
  username text unique check (username ~ '^[a-z][a-z0-9._]{2,29}$' and username !~ '\.\.' and username !~ '[._]$'),
  username_changed_at timestamptz,
  programme_id text check (programme_id ~ '^[a-z0-9-]{2,30}$'),
  -- Intake trimester code, e.g. '241' = Spring 2024 (B.Pharm intakes are Spring or Fall: '1' or '3').
  intake text check (intake ~ '^\d\d[123]$'),
  setup_complete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles: read own" on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
grant select on public.profiles to authenticated;
-- No insert or update policies: rows are made by the trigger below and changed through the functions here.

/* The programme an email address points to ("x123456@bscse.uiu.ac.bd" → cse), if known. */
create function private.programme_of_email(e text)
returns text
language sql
stable
set search_path = ''
as $$
  select d.programme_id from public.programme_email_domains d
   where lower(coalesce(e, '')) like '%@' || d.domain || '.uiu.ac.bd'
$$;

create function private.make_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, programme_id) values (new.id, private.programme_of_email(new.email))
  on conflict (user_id) do nothing;
  return new;
end;
$$;
create trigger make_profile after insert on auth.users for each row execute function private.make_profile();

-- Accounts that exist already: they finished setup on their devices before this table existed.
insert into public.profiles (user_id, programme_id, setup_complete)
select u.id, private.programme_of_email(u.email), true from auth.users u
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Usernames
-- ---------------------------------------------------------------------------

create table private.reserved_usernames (name text primary key check (name = lower(name)));
insert into private.reserved_usernames (name) values
  ('admin'), ('administrator'), ('root'), ('staff'), ('support'), ('help'), ('routine'), ('rutin'), ('uiu'),
  ('system'), ('api'), ('null'), ('undefined'), ('owner'), ('moderator'), ('mod'), ('security'), ('test'),
  ('super_admin'), ('superadmin'), ('rep'), ('editor'), ('team'), ('official'), ('feedback'), ('reports'),
  ('today'), ('calendar'), ('courses'), ('tasks'), ('marks'), ('calculator'), ('settings'), ('privacy'),
  ('terms'), ('developer'), ('profile'), ('search'), ('export'), ('signin'), ('signup'), ('login'), ('logout');

-- A name given up stays held for 30 days, so nobody can take it to pass as its old owner.
create table private.username_holds (
  username text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  until timestamptz not null
);

-- Counters for rate limits: `key` is e.g. 'available:<uid>' or 'signin:<ip>'.
create table private.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);

/* Counts one attempt for `key`; false once `max` attempts were made inside the window. */
create function private.hit(k text, max integer, win interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  insert into private.rate_limits as r (key, window_start, hits) values (k, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start < now() - win then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - win then now() else r.window_start end
  returning hits into n;
  return n <= max;
end;
$$;

/* Why a username can't be used, or null when it can (by `me`). */
create function private.username_problem(name text, me uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if name is null or length(name) < 3 then return 'Use at least 3 characters.'; end if;
  if length(name) > 30 then return 'Use at most 30 characters.'; end if;
  if name !~ '^[a-z]' then return 'Start with a letter.'; end if;
  if name !~ '^[a-z0-9._]+$' then return 'Use only letters, numbers, dots and underscores.'; end if;
  if name ~ '\.\.' or name ~ '[._]$' then return 'Don''t end with a dot or underscore, or use two dots together.'; end if;
  if exists (select 1 from private.reserved_usernames r where r.name = username_problem.name) then return 'That username is reserved.'; end if;
  if exists (select 1 from public.profiles p where p.username = username_problem.name and p.user_id <> me)
     or exists (select 1 from private.username_holds h where h.username = username_problem.name and h.user_id <> me and h.until > now()) then
    return 'That username is taken.';
  end if;
  return null;
end;
$$;

/* Whether a username is free for the caller. Signed-in users only, and rate-limited, so it can't be used to list accounts. */
create function public.username_check(name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.hit('available:' || me, 30, interval '10 minutes') then
    raise exception 'Too many checks. Wait a few minutes and try again.' using errcode = 'P0001';
  end if;
  return private.username_problem(lower(trim(name)), me);
end;
$$;

/* Sets or changes the caller's username: once every 30 days; the old one is held for 30 days. */
create function public.set_username(name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  clean text := lower(trim(name));
  problem text;
  current_name text;
  changed timestamptz;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select p.username, p.username_changed_at into current_name, changed from public.profiles p where p.user_id = me for update;
  if not found then raise exception 'No profile for this account.' using errcode = 'P0001'; end if;
  if current_name = clean then return clean; end if;
  problem := private.username_problem(clean, me);
  if problem is not null then raise exception '%', problem using errcode = 'P0001'; end if;
  if current_name is not null and changed > now() - interval '30 days' then
    raise exception 'You can change your username again on %.', to_char((changed + interval '30 days') at time zone 'Asia/Dhaka', 'DD Mon YYYY') using errcode = 'P0001';
  end if;
  if current_name is not null then
    insert into private.username_holds (username, user_id, until) values (current_name, me, now() + interval '30 days')
    on conflict (username) do update set user_id = excluded.user_id, until = excluded.until;
  end if;
  delete from private.username_holds h where h.username = clean and h.user_id = me;
  update public.profiles set username = clean, username_changed_at = now(), updated_at = now() where user_id = me;
  return clean;
end;
$$;

/* Finishes setup: programme and intake batch; a username is needed first. */
create function public.complete_setup(programme text, intake_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.user_id = me and p.username is not null) then
    raise exception 'Choose a username first.' using errcode = 'P0001';
  end if;
  update public.profiles
     set programme_id = programme, intake = intake_code, setup_complete = true, updated_at = now()
   where user_id = me;
end;
$$;

/* Programme and intake changes later (Settings). */
create function public.update_profile(programme text, intake_code text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set programme_id = programme, intake = intake_code, updated_at = now()
   where user_id = (select auth.uid())
$$;

/* For the username sign-in function only (service role): the account's email, or null. */
create function public.email_for_username(name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email from public.profiles p join auth.users u on u.id = p.user_id where p.username = lower(trim(name))
$$;

/* For the username sign-in function only: one attempt for `k`; false when over the limit. */
create function public.signin_attempt(k text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select private.hit('signin:' || k, 10, interval '15 minutes')
$$;

revoke execute on function public.username_check(text), public.set_username(text), public.complete_setup(text, text), public.update_profile(text, text) from public, anon;
grant execute on function public.username_check(text), public.set_username(text), public.complete_setup(text, text), public.update_profile(text, text) to authenticated;
revoke execute on function public.email_for_username(text), public.signin_attempt(text) from public, anon, authenticated;
grant execute on function public.email_for_username(text), public.signin_attempt(text) to service_role;
