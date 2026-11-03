-- Admin panel (update 5): academic data (the programme catalog and course lists) as published versions, announcements,
-- people management and an overview. Staff powers keep needing a second factor (private.my_role() is null without
-- one). New staff areas: 'catalog' (programmes, curricula, course lists), 'content' (announcements), 'people'
-- (student accounts). As elsewhere: reps draft, admins publish and act, the super admin does everything.

alter table public.staff_scopes drop constraint staff_scopes_kind_check;
alter table public.staff_scopes add constraint staff_scopes_kind_check check (kind in ('calendar', 'subject', 'area'));
alter table public.staff_scopes drop constraint staff_scopes_format;
alter table public.staff_scopes add constraint staff_scopes_format check (
  (kind = 'calendar' and scope ~ '^[a-z][a-z-]{0,30}$')
  or (kind = 'subject' and scope ~ '^[A-Z]{2,6}$')
  or (kind = 'area' and scope in ('catalog', 'content', 'people'))
);

-- ---------------------------------------------------------------------------
-- The catalog: programmes, curricula and email domains (one document per version) and each programme's course lists
-- ---------------------------------------------------------------------------

create table public.catalog_versions (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'draft' check (status in ('draft', 'published')),
  version integer,
  based_on integer,
  -- The shape of data/uiu/catalog.json: {institution, source, schools: [{id, name, departments: [...]}]}.
  content jsonb not null check (jsonb_typeof(content -> 'schools') = 'array'),
  note text check (char_length(note) <= 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint published_has_version check (status = 'draft' or version is not null),
  unique (version)
);

create table public.catalog_course_files (
  version_id uuid not null references public.catalog_versions (id) on delete cascade,
  programme_id text not null check (programme_id ~ '^[a-z0-9-]{2,30}$'),
  -- The shape of data/uiu/courses/<programme>.json: {programme, curricula: [{id, name, courses: [...], plan?}]}.
  content jsonb not null check (content ->> 'programme' = programme_id and jsonb_typeof(content -> 'curricula') = 'array'),
  updated_at timestamptz not null default now(),
  primary key (version_id, programme_id)
);

alter table public.catalog_versions enable row level security;
alter table public.catalog_course_files enable row level security;

create policy "catalog: everyone reads published, catalog staff read all" on public.catalog_versions for select to anon, authenticated
  using (status = 'published' or (select private.can('area', 'catalog', 'rep')));
create policy "catalog: catalog staff make drafts" on public.catalog_versions for insert to authenticated
  with check ((select private.can('area', 'catalog', 'rep')) and created_by = (select auth.uid()) and status = 'draft');
create policy "catalog: reps edit their drafts, catalog admins any draft" on public.catalog_versions for update to authenticated
  using (status = 'draft' and ((select private.can('area', 'catalog', 'admin')) or (created_by = (select auth.uid()) and (select private.can('area', 'catalog', 'rep')))))
  with check ((select private.can('area', 'catalog', 'rep')));
create policy "catalog: drafts can be deleted by their author or a catalog admin" on public.catalog_versions for delete to authenticated
  using (status = 'draft' and ((select private.can('area', 'catalog', 'admin')) or created_by = (select auth.uid())));
grant select on public.catalog_versions to anon, authenticated;
grant insert, update (content, note, status), delete on public.catalog_versions to authenticated;

create policy "course files: everyone reads published, catalog staff read all" on public.catalog_course_files for select to anon, authenticated
  using (exists (select 1 from public.catalog_versions v where v.id = version_id and (v.status = 'published' or (select private.can('area', 'catalog', 'rep')))));
create policy "course files: written into drafts by those who may edit them" on public.catalog_course_files for all to authenticated
  using (exists (select 1 from public.catalog_versions v where v.id = version_id and v.status = 'draft' and (select private.can('area', 'catalog', 'rep'))))
  with check (exists (select 1 from public.catalog_versions v where v.id = version_id and v.status = 'draft' and (select private.can('area', 'catalog', 'rep'))));
grant select on public.catalog_course_files to anon, authenticated;
grant insert, update, delete on public.catalog_course_files to authenticated;

/* Publishing: catalog admins only; it numbers the version; published versions never change. Every change is audited. */
create function private.catalog_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Only publishing numbers a version.
    new.version := null;
    new.published_at := null;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'published' then
      raise exception 'A published catalog can''t be changed. Start a new draft.' using errcode = '42501';
    end if;
    if new.status = 'published' then
      if not private.can('area', 'catalog', 'admin') then
        raise exception 'Only a catalog admin can publish.' using errcode = '42501';
      end if;
      new.version := coalesce((select max(v.version) from public.catalog_versions v), 0) + 1;
      new.published_at := now();
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
create trigger catalog_workflow before insert or update on public.catalog_versions for each row execute function private.catalog_workflow();

create function private.audit_catalog()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values (
    (select auth.uid()),
    case when tg_op = 'INSERT' then 'catalog.draft' when tg_op = 'DELETE' then 'catalog.deleted'
         when new.status = 'published' and old.status = 'draft' then 'catalog.published' else 'catalog.edited' end,
    'catalog_version',
    coalesce(new.id, old.id)::text,
    jsonb_build_object('version', coalesce(new.version, old.version), 'note', coalesce(new.note, old.note)),
    'area', 'catalog'
  );
  return null;
end;
$$;
create trigger audit_catalog after insert or update or delete on public.catalog_versions for each row execute function private.audit_catalog();

-- ---------------------------------------------------------------------------
-- Announcements
-- ---------------------------------------------------------------------------

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  -- Plain text with line breaks; links are written as plain https:// addresses. Shown as text, never as HTML.
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  -- Who sees it: every student (null), or only these programmes / intakes.
  programmes text[] check (programmes is null or cardinality(programmes) between 1 and 30),
  intakes text[] check (intakes is null or (cardinality(intakes) between 1 and 30 and array_to_string(intakes, ',') ~ '^\d\d[123](,\d\d[123])*$')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint ends_after_start check (ends_at is null or ends_at > starts_at)
);
alter table public.announcements enable row level security;

/* Whether an announcement is for the signed-in student (their programme and intake from public.profiles). */
create function private.announcement_for_me(a public.announcements)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.user_id = (select auth.uid())
       and (a.programmes is null or p.programme_id = any (a.programmes))
       and (a.intakes is null or p.intake = any (a.intakes))
  )
$$;
revoke execute on function private.announcement_for_me(public.announcements) from public, anon;
grant execute on function private.announcement_for_me(public.announcements) to authenticated;

create policy "announcements: students see current ones meant for them; content staff see all" on public.announcements for select to authenticated
  using (
    (status = 'published' and starts_at <= now() and (ends_at is null or ends_at > now()) and private.announcement_for_me(announcements))
    or (select private.can('area', 'content', 'rep'))
  );
create policy "announcements: content staff write drafts" on public.announcements for insert to authenticated
  with check ((select private.can('area', 'content', 'rep')) and created_by = (select auth.uid()) and status = 'draft');
create policy "announcements: content staff edit; publishing is checked by the trigger" on public.announcements for update to authenticated
  using ((select private.can('area', 'content', 'rep'))) with check ((select private.can('area', 'content', 'rep')));
create policy "announcements: content admins delete drafts" on public.announcements for delete to authenticated
  using (status = 'draft' and (select private.can('area', 'content', 'admin')));
grant select, insert, update (title, body, programmes, intakes, starts_at, ends_at, status), delete on public.announcements to authenticated;

create function private.announcement_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.published_at := null;
    return new;
  end if;
  if new.status is distinct from old.status and new.status in ('published', 'archived') and not private.can('area', 'content', 'admin') then
    raise exception 'Only a content admin can publish or take down an announcement.' using errcode = '42501';
  end if;
  if old.status = 'published' and new.status = 'published' and (new.title, new.body, new.programmes, new.intakes) is distinct from (old.title, old.body, old.programmes, old.intakes) then
    raise exception 'Take it down first, then edit it.' using errcode = '42501';
  end if;
  if new.status = 'published' and old.status <> 'published' then new.published_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger announcement_workflow before insert or update on public.announcements for each row execute function private.announcement_workflow();

create function private.audit_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values (
    (select auth.uid()),
    case when tg_op = 'INSERT' then 'announcement.draft' when tg_op = 'DELETE' then 'announcement.deleted'
         when new.status <> old.status then 'announcement.' || new.status else 'announcement.edited' end,
    'announcement', coalesce(new.id, old.id)::text,
    jsonb_build_object('title', coalesce(new.title, old.title)),
    'area', 'content'
  );
  return null;
end;
$$;
create trigger audit_announcement after insert or update or delete on public.announcements for each row execute function private.audit_announcement();

-- ---------------------------------------------------------------------------
-- People: find a student account, suspend or restore it. Staff never see a student's (encrypted) data.
-- ---------------------------------------------------------------------------

create function public.people_search(q text)
returns table (user_id uuid, email text, username text, programme_id text, intake text, setup_complete boolean, created_at timestamptz, last_sign_in_at timestamptz, suspended boolean, staff_role text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can('area', 'people', 'admin') then
    raise exception 'Only a people admin can look up accounts.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(q, ''))) < 3 then
    raise exception 'Type at least 3 characters of a username or email.' using errcode = 'P0001';
  end if;
  return query
    select u.id, u.email::text, p.username, p.programme_id, p.intake, coalesce(p.setup_complete, false), u.created_at, u.last_sign_in_at,
           coalesce(u.banned_until > now(), false), s.role
      from auth.users u
      left join public.profiles p on p.user_id = u.id
      left join public.staff s on s.user_id = u.id
     where u.email ilike '%' || btrim(q) || '%' or p.username ilike '%' || lower(btrim(q)) || '%'
     order by u.created_at desc
     limit 50;
end;
$$;

/* Suspends (or restores) a student account. Staff accounts are managed on the Team page instead. */
create function public.people_suspend(target uuid, suspend boolean, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can('area', 'people', 'admin') then
    raise exception 'Only a people admin can suspend accounts.' using errcode = '42501';
  end if;
  if exists (select 1 from public.staff s where s.user_id = target) then
    raise exception 'That is a staff account: change it on the Team page.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then
    raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001';
  end if;
  update auth.users set banned_until = case when suspend then 'infinity'::timestamptz else null end where id = target;
  if not found then raise exception 'No such account.' using errcode = 'P0001'; end if;
  -- Signed-in devices are signed out at once.
  if suspend then delete from auth.refresh_tokens where user_id = target::text; delete from auth.sessions where user_id = target; end if;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), case when suspend then 'person.suspended' else 'person.restored' end, 'user', target::text, jsonb_build_object('reason', btrim(why)), 'area', 'people');
end;
$$;

-- ---------------------------------------------------------------------------
-- Overview: what needs attention, for whoever is looking (counts only what their role can see).
-- ---------------------------------------------------------------------------

create function public.staff_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare out jsonb := '{}'::jsonb;
begin
  if private.my_role() is null then raise exception 'Staff only.' using errcode = '42501'; end if;
  if private.my_role() in ('super_admin', 'admin') then
    out := out || jsonb_build_object(
      'reports_open', (select count(*) from public.feedback_reports r where r.status in ('new', 'in_progress')),
      'reports_new', (select count(*) from public.feedback_reports r where r.status = 'new'));
  end if;
  out := out || jsonb_build_object(
    'calendar_drafts', (select count(*) from public.calendar_versions c where c.status in ('draft', 'submitted'))
  );
  if private.can('area', 'catalog', 'rep') then
    out := out || jsonb_build_object('catalog_drafts', (select count(*) from public.catalog_versions c where c.status = 'draft'));
  end if;
  if private.can('area', 'content', 'rep') then
    out := out || jsonb_build_object('announcements_live', (select count(*) from public.announcements a where a.status = 'published' and a.starts_at <= now() and (a.ends_at is null or a.ends_at > now())));
  end if;
  if private.can('area', 'people', 'admin') then
    out := out || jsonb_build_object(
      'accounts', (select count(*) from auth.users),
      'accounts_this_week', (select count(*) from auth.users u where u.created_at > now() - interval '7 days'),
      'setup_unfinished', (select count(*) from public.profiles p where not p.setup_complete));
  end if;
  return out;
end;
$$;

revoke execute on function public.people_search(text), public.people_suspend(uuid, boolean, text), public.staff_overview() from public, anon;
grant execute on function public.people_search(text), public.people_suspend(uuid, boolean, text), public.staff_overview() to authenticated;
