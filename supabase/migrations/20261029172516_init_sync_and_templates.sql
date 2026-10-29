-- রুটিন Phase 2: per-user sync records and section templates.
-- Every table in `public` has RLS enabled. Privileges are granted explicitly, never by default.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------------
-- Sync: one row per local record. Newest edit wins per record; deletions are
-- kept as tombstones (deleted = true, data = null) so other devices learn of them.
-- ---------------------------------------------------------------------------

create sequence public.records_rev_seq;

create table public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tbl text not null check (tbl in ('courses', 'assessments', 'events', 'tasks', 'categories', 'classLogs', 'settings', 'presets')),
  id text not null check (char_length(id) between 1 and 200),
  data jsonb,
  deleted boolean not null default false,
  -- Client edit time: decides which edit wins.
  updated_at timestamptz not null,
  -- Server change counter: devices pull everything after the last rev they saw.
  rev bigint not null default nextval('public.records_rev_seq'),
  primary key (user_id, tbl, id),
  constraint records_data_or_tombstone check (deleted = (data is null)),
  constraint records_data_size check (data is null or pg_column_size(data) <= 65536)
);

alter sequence public.records_rev_seq owned by public.records.rev;
create index records_user_rev_idx on public.records (user_id, rev);

alter table public.records enable row level security;

revoke all on public.records from anon, authenticated;
grant select, insert, update on public.records to authenticated;
grant usage on sequence public.records_rev_seq to authenticated;

create policy "records: read own" on public.records
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "records: insert own" on public.records
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "records: update own" on public.records
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

/*
  Push a batch of local changes. Runs as the caller (RLS applies).
  - A row only overwrites the server copy when its updated_at is newer.
  - Client clocks are clamped to at most 5 minutes in the future.
  - Pushes for one user are serialised, so `rev` order matches commit order and
    a device pulling "rev > cursor" never skips a row.
  Returns the server copy of every pushed key, so a device whose edit lost learns the winner.
*/
create function public.push_records(changes jsonb)
returns setof public.records
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 500 then
    raise exception 'changes must be an array of at most 500 rows' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  insert into public.records as r (user_id, tbl, id, data, deleted, updated_at)
  select uid, c.tbl, c.id,
         case when coalesce(c.deleted, false) then null else c.data end,
         coalesce(c.deleted, false),
         least(c.updated_at, now() + interval '5 minutes')
  from jsonb_to_recordset(changes) as c (tbl text, id text, data jsonb, deleted boolean, updated_at timestamptz)
  on conflict (user_id, tbl, id) do update
    set data = excluded.data,
        deleted = excluded.deleted,
        updated_at = excluded.updated_at,
        rev = nextval('public.records_rev_seq')
    where r.updated_at < excluded.updated_at;

  return query
    select r.*
    from public.records r
    join jsonb_to_recordset(changes) as c (tbl text, id text) on r.tbl = c.tbl and r.id = c.id
    where r.user_id = uid;
end;
$$;

revoke execute on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Section templates: (trimester, course code, section) → class times. No personal data.
-- The first student publishes, others adopt, anyone can report it wrong,
-- reps (app_metadata.role = admin/editor) mark it verified.
-- ---------------------------------------------------------------------------

create table public.section_templates (
  id uuid primary key default gen_random_uuid(),
  trimester_id text not null check (char_length(trimester_id) between 1 and 40),
  course_code text not null check (course_code = upper(course_code) and char_length(course_code) between 2 and 20),
  section text not null check (section = upper(section) and char_length(section) between 1 and 10),
  kind text not null check (kind in ('theory', 'lab')),
  title text not null check (char_length(title) between 1 and 200),
  teacher text check (char_length(teacher) <= 120),
  sessions jsonb not null check (jsonb_typeof(sessions) = 'array' and jsonb_array_length(sessions) between 1 and 6),
  verified boolean not null default false,
  report_count integer not null default 0 check (report_count >= 0),
  -- Never exposed through the API (see column grants below).
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trimester_id, course_code, section)
);

create index section_templates_created_by_idx on public.section_templates (created_by);

alter table public.section_templates enable row level security;

revoke all on public.section_templates from anon, authenticated;
grant select (id, trimester_id, course_code, section, kind, title, teacher, sessions, verified, report_count, created_at, updated_at)
  on public.section_templates to anon, authenticated;
grant insert (trimester_id, course_code, section, kind, title, teacher, sessions)
  on public.section_templates to authenticated;
grant update (kind, title, teacher, sessions, verified)
  on public.section_templates to authenticated;
grant delete on public.section_templates to authenticated;

create policy "templates: anyone can read" on public.section_templates
  for select to anon, authenticated
  using (true);

create policy "templates: publish as yourself" on public.section_templates
  for insert to authenticated
  with check ((select auth.uid()) = created_by and verified = false);

create policy "templates: publisher or rep can edit" on public.section_templates
  for update to authenticated
  using (
    (select auth.uid()) = created_by
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin', 'editor')
  )
  with check (
    (select auth.uid()) = created_by
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin', 'editor')
  );

create policy "templates: publisher can delete unverified, reps any" on public.section_templates
  for delete to authenticated
  using (
    ((select auth.uid()) = created_by and not verified)
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin', 'editor')
  );

-- Only reps change `verified`; any content edit by a non-rep clears it.
create function private.guard_template_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  is_rep boolean := coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin', 'editor'), false);
  content_changed boolean := (new.kind, new.title, new.teacher, new.sessions) is distinct from (old.kind, old.title, old.teacher, old.sessions);
begin
  if new.verified is distinct from old.verified and not is_rep then
    raise exception 'only reps can verify a template' using errcode = '42501';
  end if;
  if content_changed then
    new.updated_at := now();
    if not is_rep then
      new.verified := false;
    end if;
  end if;
  return new;
end;
$$;

create trigger section_templates_guard
  before update on public.section_templates
  for each row execute function private.guard_template_update();

-- Reports ("this template is wrong"). One per user per template.
create table public.template_reports (
  template_id uuid not null references public.section_templates (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason text check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  primary key (template_id, user_id)
);

create index template_reports_user_id_idx on public.template_reports (user_id);

alter table public.template_reports enable row level security;

revoke all on public.template_reports from anon, authenticated;
grant select, insert, delete on public.template_reports to authenticated;

create policy "reports: read own" on public.template_reports
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "reports: file as yourself" on public.template_reports
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "reports: withdraw own" on public.template_reports
  for delete to authenticated
  using ((select auth.uid()) = user_id);

/*
  Keeps section_templates.report_count in step with template_reports.
  SECURITY DEFINER because the reporter does not own the template. It lives in the
  unexposed `private` schema, only touches the count of the reported template, and
  is not executable by API roles.
*/
create function private.sync_report_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := coalesce(new.template_id, old.template_id);
begin
  update public.section_templates t
     set report_count = (select count(*) from public.template_reports r where r.template_id = tid)
   where t.id = tid;
  return null;
end;
$$;

revoke execute on function private.sync_report_count() from public, anon, authenticated;
revoke execute on function private.guard_template_update() from public, anon;

create trigger template_reports_count
  after insert or delete on public.template_reports
  for each row execute function private.sync_report_count();
