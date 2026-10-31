-- রুটিন staff roles v2: one super admin, admins and reps who work only in their assigned areas,
-- two-factor sign-in required for every staff power.
--
--   super_admin  the owner; every permission. Exactly one. Cannot be granted, changed or removed
--                through the API (only with direct database access, see "Transferring" below).
--   admin        full control inside assigned areas: publish/reject calendars, verify templates,
--                appoint reps in those areas, read the areas' audit log.
--   rep          drafts and submits calendar changes, verifies section templates, in assigned areas.
--
-- Areas (staff_scopes):
--   calendar / <series>   an academic calendar series: undergraduate, graduate, pharmacy…
--                         trimester 'uiu-263' is series 'undergraduate', 'uiu-263-graduate' is 'graduate'.
--   subject  / <PREFIX>   section templates and reports for course codes starting with it (CSE, PHY…).
--
-- Roles live in tables checked on every request, so a removal takes effect at once (the old
-- app_metadata role only changed when the user's token refreshed). Staff powers need an aal2
-- session (signed in with a second factor); with only a password the same user is a student.
--
-- Transferring super admin (SQL editor, as the database owner):
--   begin;
--   update public.staff set role = 'admin' where role = 'super_admin';
--   insert into public.staff (user_id, role) values ('<new owner uuid>', 'super_admin')
--     on conflict (user_id) do update set role = 'super_admin', expires_at = null;
--   commit;

-- ---------------------------------------------------------------------------
-- Tables (no direct API access: everything goes through the functions below)
-- ---------------------------------------------------------------------------

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('super_admin', 'admin', 'rep')),
  expires_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_super_admin_never_expires check (role <> 'super_admin' or expires_at is null)
);
-- At most one super admin.
create unique index staff_one_super_admin on public.staff (role) where role = 'super_admin';
create index staff_created_by_idx on public.staff (created_by);

/* Deleting the super admin's account, or the row itself, is refused: hand the role over first (see top). */
create function private.protect_super_admin()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.role = 'super_admin' then
    raise exception 'the super admin cannot be deleted; hand the role over first' using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke execute on function private.protect_super_admin() from public, anon, authenticated;
create trigger staff_protect_super_admin before delete on public.staff
  for each row execute function private.protect_super_admin();

create table public.staff_scopes (
  user_id uuid not null references public.staff (user_id) on delete cascade,
  kind text not null check (kind in ('calendar', 'subject')),
  scope text not null,
  primary key (user_id, kind, scope),
  constraint staff_scopes_format check (
    (kind = 'calendar' and scope ~ '^[a-z][a-z-]{0,30}$')
    or (kind = 'subject' and scope ~ '^[A-Z]{2,6}$')
  )
);

alter table public.staff enable row level security;
alter table public.staff_scopes enable row level security;
revoke all on public.staff, public.staff_scopes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Permission checks. SECURITY DEFINER because callers cannot read the staff tables.
-- ---------------------------------------------------------------------------

/* The caller's role, ignoring two-factor (for the UI to say "set up 2FA"). */
create function private.staff_role_of(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.role from public.staff s
   where s.user_id = uid and (s.expires_at is null or s.expires_at > now())
$$;

/* The caller's effective role: only with a second factor on this session. */
create function private.my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2' then private.staff_role_of((select auth.uid())) end
$$;

/* Whether a user has a verified second factor (an authenticator app set up and confirmed). */
create function private.has_verified_factor(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = uid and f.status = 'verified')
$$;
revoke execute on function private.has_verified_factor(uuid) from public, anon, authenticated;

create function private.role_rank(r text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case r when 'super_admin' then 3 when 'admin' then 2 when 'rep' then 1 else 0 end
$$;

create function private.is_staff()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.my_role() is not null
$$;

create function private.is_super_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(private.my_role() = 'super_admin', false)
$$;

/* May the caller act on this area with at least this role? The super admin may act everywhere. */
create function private.can(p_kind text, p_scope text, p_min_role text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r text := private.my_role();
begin
  if r is null then
    return false;
  end if;
  if r = 'super_admin' then
    return true;
  end if;
  return private.role_rank(r) >= private.role_rank(p_min_role)
    and exists (
      select 1 from public.staff_scopes sc
       where sc.user_id = (select auth.uid()) and sc.kind = p_kind and sc.scope = p_scope
    );
end;
$$;

/* 'uiu-263' → 'undergraduate'; 'uiu-263-graduate' → 'graduate'. */
create function private.calendar_series(trimester_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when trimester_id ~ '^[a-z]+-\d{3}-[a-z][a-z-]*$'
              then regexp_replace(trimester_id, '^[a-z]+-\d{3}-', '')
              else 'undergraduate' end
$$;

/* 'CSE 3421' → 'CSE'. */
create function private.subject_of(course_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(substring(course_code from '^[A-Za-z]+'))
$$;

revoke execute on function private.staff_role_of(uuid) from public, anon, authenticated;
revoke execute on function private.my_role(), private.role_rank(text), private.is_staff(), private.is_super_admin(),
  private.can(text, text, text), private.calendar_series(text), private.subject_of(text) from public;
grant execute on function private.my_role(), private.role_rank(text), private.is_staff(), private.is_super_admin(),
  private.can(text, text, text), private.calendar_series(text), private.subject_of(text) to anon, authenticated;

/*
  The old check, kept for anything outside this migration that still calls it. It now follows the new
  model without areas: 'admin' means the super admin, 'editor' means any staff member.
*/
create or replace function private.has_role(roles text[])
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when 'admin' = any (roles) and private.is_super_admin() then true
    when 'editor' = any (roles) and private.is_staff() then true
    else false
  end
$$;

-- ---------------------------------------------------------------------------
-- Existing staff: the one admin becomes the super admin, editors become reps (no areas
-- yet: the super admin assigns them). Then the old app_metadata role is removed.
-- ---------------------------------------------------------------------------

insert into public.staff (user_id, role)
select u.id, 'super_admin' from auth.users u
 where u.raw_app_meta_data ->> 'role' = 'admin'
   and (select count(*) from auth.users a where a.raw_app_meta_data ->> 'role' = 'admin') = 1;

insert into public.staff (user_id, role)
select u.id, case u.raw_app_meta_data ->> 'role' when 'admin' then 'admin' else 'rep' end
  from auth.users u
 where u.raw_app_meta_data ->> 'role' in ('admin', 'editor')
on conflict (user_id) do nothing;

update auth.users set raw_app_meta_data = raw_app_meta_data - 'role' where raw_app_meta_data ? 'role';

-- ---------------------------------------------------------------------------
-- Institutions and trimesters: the super admin only.
-- ---------------------------------------------------------------------------

drop policy "institutions: admin writes" on public.institutions;
drop policy "institutions: admin updates" on public.institutions;
drop policy "trimesters: admin writes" on public.trimesters;
drop policy "trimesters: admin updates" on public.trimesters;
create policy "institutions: super admin writes" on public.institutions for insert to authenticated with check ((select private.is_super_admin()));
create policy "institutions: super admin updates" on public.institutions for update to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));
create policy "trimesters: super admin writes" on public.trimesters for insert to authenticated with check ((select private.is_super_admin()));
create policy "trimesters: super admin updates" on public.trimesters for update to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

-- ---------------------------------------------------------------------------
-- Calendar versions, by series: reps draft and submit, admins publish and reject.
-- ---------------------------------------------------------------------------

drop policy "calendar: users read published, staff read all" on public.calendar_versions;
drop policy "calendar: staff create drafts" on public.calendar_versions;
drop policy "calendar: editors edit own unpublished, admin any unpublished" on public.calendar_versions;
drop policy "calendar: delete own unpublished drafts" on public.calendar_versions;

create policy "calendar: users read published, staff read their series" on public.calendar_versions
  for select to authenticated
  using (status = 'published' or (select private.can('calendar', private.calendar_series(trimester_id), 'rep')));

create policy "calendar: staff create drafts in their series" on public.calendar_versions
  for insert to authenticated
  with check (
    (select private.can('calendar', private.calendar_series(trimester_id), 'rep'))
    and created_by = (select auth.uid())
    and status = 'draft'
  );

create policy "calendar: reps edit own unpublished, admins any unpublished, in their series" on public.calendar_versions
  for update to authenticated
  using (
    status <> 'published'
    and (
      (select private.can('calendar', private.calendar_series(trimester_id), 'admin'))
      or ((select private.can('calendar', private.calendar_series(trimester_id), 'rep')) and created_by = (select auth.uid()))
    )
  )
  with check (
    (select private.can('calendar', private.calendar_series(trimester_id), 'admin'))
    or (
      (select private.can('calendar', private.calendar_series(trimester_id), 'rep'))
      and created_by = (select auth.uid())
      and status in ('draft', 'submitted')
    )
  );

create policy "calendar: delete unpublished, own or as the series admin" on public.calendar_versions
  for delete to authenticated
  using (
    status <> 'published'
    and (
      (select private.can('calendar', private.calendar_series(trimester_id), 'admin'))
      or ((select private.can('calendar', private.calendar_series(trimester_id), 'rep')) and created_by = (select auth.uid()))
    )
  );

create or replace function private.calendar_version_workflow()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  is_admin boolean := (select private.can('calendar', private.calendar_series(new.trimester_id), 'admin'));
begin
  if old.status = 'published' then
    -- The one change allowed: an account deletion clearing who created or reviewed it (ON DELETE SET NULL).
    if (to_jsonb(new) - 'created_by' - 'reviewed_by') = (to_jsonb(old) - 'created_by' - 'reviewed_by')
       and (new.created_by is null or new.created_by = old.created_by)
       and (new.reviewed_by is null or new.reviewed_by = old.reviewed_by) then
      return new;
    end if;
    raise exception 'published calendar versions cannot be changed' using errcode = '42501';
  end if;
  if new.status in ('published', 'rejected') and new.status is distinct from old.status and not is_admin then
    raise exception 'only an admin of this calendar can publish or reject a version' using errcode = '42501';
  end if;
  new.updated_at := now();
  if new.content is distinct from old.content and new.status = old.status and old.status in ('submitted', 'rejected') then
    new.status := 'draft';
  end if;
  if new.status = 'submitted' and old.status is distinct from 'submitted' then
    new.submitted_at := now();
  end if;
  if new.status in ('published', 'rejected') then
    new.reviewed_by := (select auth.uid());
    new.reviewed_at := now();
  end if;
  if new.status = 'published' then
    perform pg_advisory_xact_lock(hashtextextended('calendar:' || new.trimester_id, 0));
    select coalesce(max(v.version), 0) + 1 into new.version
      from public.calendar_versions v
     where v.trimester_id = new.trimester_id and v.status = 'published';
    new.published_at := now();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Calendar PDFs: staff with any calendar area upload; reading stays public.
-- ---------------------------------------------------------------------------

drop policy "calendar pdfs: staff upload" on storage.objects;
drop policy "calendar pdfs: staff replace" on storage.objects;
drop policy "calendar pdfs: staff read for upsert" on storage.objects;

/* Whether the caller works on any calendar series (the PDF path starts with the trimester id). */
create function private.can_calendar_path(path text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.can('calendar', private.calendar_series(split_part(path, '/', 1)), 'rep')
$$;
revoke execute on function private.can_calendar_path(text) from public;
grant execute on function private.can_calendar_path(text) to authenticated;

create policy "calendar pdfs: staff upload for their series" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'calendar-pdfs' and (select private.can_calendar_path(name)));
-- No update or delete policy: an uploaded PDF never changes, so the file behind a published
-- (immutable) version can't be swapped. Re-attaching uploads a new file under a new name.

-- ---------------------------------------------------------------------------
-- Section templates, by subject prefix: reps verify, edit and delete in their subjects.
-- ---------------------------------------------------------------------------

drop policy "templates: publisher or rep can edit" on public.section_templates;
drop policy "templates: publisher can delete unverified, reps any" on public.section_templates;

create policy "templates: publisher or subject staff can edit" on public.section_templates
  for update to authenticated
  using ((select auth.uid()) = created_by or (select private.can('subject', private.subject_of(course_code), 'rep')))
  with check ((select auth.uid()) = created_by or (select private.can('subject', private.subject_of(course_code), 'rep')));

create policy "templates: publisher deletes unverified, subject staff any" on public.section_templates
  for delete to authenticated
  using (
    ((select auth.uid()) = created_by and not verified)
    or (select private.can('subject', private.subject_of(course_code), 'rep'))
  );

create or replace function private.guard_template_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  is_rep boolean := (select private.can('subject', private.subject_of(new.course_code), 'rep'));
  content_changed boolean := (new.kind, new.title, new.teacher, new.sessions) is distinct from (old.kind, old.title, old.teacher, old.sessions);
begin
  if new.verified is distinct from old.verified and not is_rep then
    raise exception 'only staff for this subject can verify a template' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- Audit log: tagged with its area. The super admin reads everything, area admins read their
-- areas, and every staff member reads their own actions.
-- ---------------------------------------------------------------------------

alter table public.audit_log add column scope_kind text, add column scope text;
create index audit_log_scope_idx on public.audit_log (scope_kind, scope, at desc);
create index audit_log_actor_idx on public.audit_log (actor, at desc);

drop policy "audit: staff read" on public.audit_log;
create policy "audit: super admin all, admins their areas, staff their own" on public.audit_log
  for select to authenticated
  using (
    (select private.is_super_admin())
    or (scope_kind is not null and (select private.can(scope_kind, scope, 'admin')))
    or (actor = (select auth.uid()) and (select private.is_staff()))
  );

create or replace function private.audit_calendar_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.calendar_versions := coalesce(new, old);
  act text;
begin
  act := case
    when tg_op = 'INSERT' and new.status = 'published' then 'status.published'
    when tg_op = 'INSERT' then 'draft.created'
    when tg_op = 'DELETE' then 'draft.deleted'
    when new.status is distinct from old.status then 'status.' || new.status
    else 'draft.edited'
  end;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values (
    (select auth.uid()),
    act,
    'calendar_version',
    r.id::text,
    jsonb_build_object(
      'trimester', r.trimester_id,
      'version', r.version,
      'status', r.status,
      'rules', jsonb_array_length(r.content -> 'rules'),
      'note', coalesce(r.review_note, r.note)
    ),
    'calendar',
    private.calendar_series(r.trimester_id)
  );
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Team management. Nobody can grant a role equal to or above their own, assign an area they
-- do not have, or change the super admin. Old role functions are removed.
-- ---------------------------------------------------------------------------

drop function public.set_user_role(text, text);
drop function private.set_user_role(text, text);
drop function public.list_staff();
drop function private.list_staff();

/* The caller's staff record: role (even before 2FA, so the app can ask for it), areas, whether 2FA is satisfied. */
create function public.my_staff()
returns table (role text, scopes jsonb, mfa_ok boolean, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.role,
         coalesce((select jsonb_agg(jsonb_build_object('kind', sc.kind, 'scope', sc.scope) order by sc.kind, sc.scope)
                     from public.staff_scopes sc where sc.user_id = s.user_id), '[]'::jsonb),
         coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2',
         s.expires_at
    from public.staff s
   where s.user_id = (select auth.uid()) and (s.expires_at is null or s.expires_at > now())
$$;
revoke execute on function public.my_staff() from public, anon;
grant execute on function public.my_staff() to authenticated;

/* Areas of a staff member, as a set of 'kind:scope'. */
create function private.scopes_of(uid uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(sc.kind || ':' || sc.scope), '{}') from public.staff_scopes sc where sc.user_id = uid
$$;
revoke execute on function private.scopes_of(uuid) from public, anon, authenticated;

/* Whether the caller (an admin) manages this staff member: a rep whose areas are all the caller's. */
create function private.manages(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_super_admin() then coalesce(private.staff_role_of(target), '') <> 'super_admin'
    when private.my_role() = 'admin' then
      exists (select 1 from public.staff s where s.user_id = target and s.role = 'rep')
      and cardinality(private.scopes_of(target)) > 0
      and private.scopes_of(target) <@ private.scopes_of((select auth.uid()))
    else false
  end
$$;
revoke execute on function private.manages(uuid) from public, anon, authenticated;

/* The team the caller manages (plus themself): the super admin sees everyone, an admin their reps. */
create function public.staff_list()
returns table (user_id uuid, email text, role text, scopes jsonb, expires_at timestamptz, created_at timestamptz, is_you boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.role_rank(private.my_role()) < 2 then
    raise exception 'only admins can see the team' using errcode = '42501';
  end if;
  return query
    select s.user_id, u.email::text, s.role,
           coalesce((select jsonb_agg(jsonb_build_object('kind', sc.kind, 'scope', sc.scope) order by sc.kind, sc.scope)
                       from public.staff_scopes sc where sc.user_id = s.user_id), '[]'::jsonb),
           s.expires_at, s.created_at, s.user_id = (select auth.uid())
      from public.staff s join auth.users u on u.id = s.user_id
     where s.user_id = (select auth.uid()) or private.manages(s.user_id)
     order by private.role_rank(s.role) desc, u.email;
end;
$$;
revoke execute on function public.staff_list() from public, anon;
grant execute on function public.staff_list() to authenticated;

/*
  Appoint or change a staff member. new_scopes: [{"kind":"calendar","scope":"undergraduate"}, …].
  Super admin: appoints admins and reps with any areas. Admin: appoints reps with areas they have.
*/
create function public.staff_set(target_email text, new_role text, new_scopes jsonb, new_expires_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my text := private.my_role();
  target uuid;
  existing text;
  wanted text[];
begin
  if private.role_rank(my) < 2 then
    raise exception 'only admins can appoint staff' using errcode = '42501';
  end if;
  if new_role not in ('admin', 'rep') then
    raise exception 'the role must be admin or rep' using errcode = '22023';
  end if;
  if my = 'admin' and new_role <> 'rep' then
    raise exception 'admins can appoint reps only' using errcode = '42501';
  end if;
  if new_expires_at is not null and new_expires_at <= now() then
    raise exception 'the end date must be in the future' using errcode = '22023';
  end if;
  if jsonb_typeof(new_scopes) is distinct from 'array' or jsonb_array_length(new_scopes) = 0 then
    raise exception 'choose at least one area' using errcode = '22023';
  end if;

  select u.id into target from auth.users u where lower(u.email) = lower(trim(target_email));
  if target is null then
    raise exception 'no one with that email has signed in yet' using errcode = 'P0002';
  end if;
  if target = me then
    raise exception 'you cannot change your own role' using errcode = '42501';
  end if;
  existing := (select s.role from public.staff s where s.user_id = target);
  if existing = 'super_admin' then
    raise exception 'the super admin cannot be changed here' using errcode = '42501';
  end if;
  if existing is not null and not private.manages(target) then
    raise exception 'that person is managed by someone else' using errcode = '42501';
  end if;
  if not private.has_verified_factor(target) then
    raise exception 'they need to turn on two-step sign-in first (Settings → Two-step sign-in)' using errcode = '42501';
  end if;

  select array_agg(distinct (e ->> 'kind') || ':' || (e ->> 'scope')) into wanted from jsonb_array_elements(new_scopes) e;
  if my = 'admin' and not (wanted <@ private.scopes_of(me)) then
    raise exception 'you can only give areas you have yourself' using errcode = '42501';
  end if;

  insert into public.staff (user_id, role, expires_at, created_by)
  values (target, new_role, new_expires_at, me)
  on conflict (user_id) do update set role = excluded.role, expires_at = excluded.expires_at, updated_at = now();

  delete from public.staff_scopes where user_id = target;
  insert into public.staff_scopes (user_id, kind, scope)
  select distinct target, e ->> 'kind', e ->> 'scope' from jsonb_array_elements(new_scopes) e;

  insert into public.audit_log (actor, action, entity, entity_id, details)
  values (me, 'staff.set', 'user', target::text,
          jsonb_build_object('role', new_role, 'scopes', new_scopes, 'expires_at', new_expires_at));
end;
$$;
revoke execute on function public.staff_set(text, text, jsonb, timestamptz) from public, anon;
grant execute on function public.staff_set(text, text, jsonb, timestamptz) to authenticated;

create function public.staff_remove(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if private.role_rank(private.my_role()) < 2 then
    raise exception 'only admins can remove staff' using errcode = '42501';
  end if;
  if target = me then
    raise exception 'you cannot remove yourself' using errcode = '42501';
  end if;
  if not private.manages(target) then
    raise exception 'you cannot remove this person' using errcode = '42501';
  end if;
  delete from public.staff where user_id = target;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values (me, 'staff.removed', 'user', target::text, '{}'::jsonb);
end;
$$;
revoke execute on function public.staff_remove(uuid) from public, anon;
grant execute on function public.staff_remove(uuid) to authenticated;
