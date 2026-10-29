-- রুটিন Phase 3: official calendar versions, roles (admin/editor), audit log, PDF attachments.
-- Roles live in auth.users.raw_app_meta_data.role ('admin' | 'editor'), which users cannot edit.

-- Role check used by policies. Reads only the caller's JWT, so SECURITY INVOKER is enough.
create function private.has_role(roles text[])
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'role') = any (roles), false)
$$;

grant usage on schema private to anon, authenticated;
revoke execute on function private.has_role(text[]) from public;
grant execute on function private.has_role(text[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------

create table public.institutions (
  id text primary key check (char_length(id) between 1 and 40),
  name text not null check (char_length(name) between 1 and 200),
  short_name text not null check (char_length(short_name) between 1 and 40)
);

create table public.trimesters (
  id text primary key check (char_length(id) between 1 and 40),
  institution_id text not null references public.institutions (id),
  code text not null check (char_length(code) between 1 and 20),
  name text not null check (char_length(name) between 1 and 100)
);
create index trimesters_institution_id_idx on public.trimesters (institution_id);

alter table public.institutions enable row level security;
alter table public.trimesters enable row level security;
revoke all on public.institutions, public.trimesters from anon, authenticated;
grant select on public.institutions, public.trimesters to anon, authenticated;
grant insert, update on public.institutions, public.trimesters to authenticated;

create policy "institutions: public read" on public.institutions for select to anon, authenticated using (true);
create policy "institutions: admin writes" on public.institutions for insert to authenticated with check ((select private.has_role(array['admin'])));
create policy "institutions: admin updates" on public.institutions for update to authenticated
  using ((select private.has_role(array['admin']))) with check ((select private.has_role(array['admin'])));
create policy "trimesters: public read" on public.trimesters for select to anon, authenticated using (true);
create policy "trimesters: admin writes" on public.trimesters for insert to authenticated with check ((select private.has_role(array['admin'])));
create policy "trimesters: admin updates" on public.trimesters for update to authenticated
  using ((select private.has_role(array['admin']))) with check ((select private.has_role(array['admin'])));

-- ---------------------------------------------------------------------------
-- Calendar versions: editors draft and submit, the admin publishes or rejects.
-- `content` holds { classesStart, classesEnd, rules[], events[], source? } (see src/engine/types.ts).
-- ---------------------------------------------------------------------------

create table public.calendar_versions (
  id uuid primary key default gen_random_uuid(),
  trimester_id text not null references public.trimesters (id),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'published', 'rejected')),
  -- Assigned when published: 1, 2, 3… per trimester.
  version integer check (version > 0),
  based_on integer,
  content jsonb not null check (
    jsonb_typeof(content) = 'object'
    and (content ->> 'classesStart') ~ '^\d{4}-\d{2}-\d{2}$'
    and (content ->> 'classesEnd') ~ '^\d{4}-\d{2}-\d{2}$'
    and jsonb_typeof(content -> 'rules') = 'array'
    and jsonb_typeof(content -> 'events') = 'array'
    and pg_column_size(content) <= 262144
  ),
  note text check (char_length(note) <= 2000),
  review_note text check (char_length(review_note) <= 2000),
  pdf_path text check (pdf_path is null or pdf_path ~ '^[A-Za-z0-9._/-]{1,200}\.pdf$'),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  published_at timestamptz,
  constraint calendar_versions_version_iff_published check ((status = 'published') = (version is not null)),
  unique (trimester_id, version)
);

create index calendar_versions_trimester_status_idx on public.calendar_versions (trimester_id, status, version desc);
create index calendar_versions_created_by_idx on public.calendar_versions (created_by);
create index calendar_versions_reviewed_by_idx on public.calendar_versions (reviewed_by);

alter table public.calendar_versions enable row level security;
revoke all on public.calendar_versions from anon, authenticated;
grant select on public.calendar_versions to anon, authenticated;
grant insert (trimester_id, based_on, content, note, pdf_path) on public.calendar_versions to authenticated;
grant update (status, content, note, review_note, pdf_path) on public.calendar_versions to authenticated;
grant delete on public.calendar_versions to authenticated;

create policy "calendar: everyone reads published" on public.calendar_versions
  for select to anon, authenticated
  using (status = 'published');

create policy "calendar: staff read all" on public.calendar_versions
  for select to authenticated
  using ((select private.has_role(array['admin', 'editor'])));

create policy "calendar: staff create drafts" on public.calendar_versions
  for insert to authenticated
  with check (
    (select private.has_role(array['admin', 'editor']))
    and created_by = (select auth.uid())
    and status = 'draft'
  );

create policy "calendar: editors edit own unpublished, admin any unpublished" on public.calendar_versions
  for update to authenticated
  using (
    status <> 'published'
    and (
      (select private.has_role(array['admin']))
      or ((select private.has_role(array['editor'])) and created_by = (select auth.uid()))
    )
  )
  with check (
    (select private.has_role(array['admin']))
    or ((select private.has_role(array['editor'])) and created_by = (select auth.uid()) and status in ('draft', 'submitted'))
  );

create policy "calendar: delete own unpublished drafts" on public.calendar_versions
  for delete to authenticated
  using (
    status <> 'published'
    and ((select private.has_role(array['admin'])) or created_by = (select auth.uid()))
  );

/*
  Workflow rules, enforced for every writer:
  - published versions never change;
  - only an admin publishes or rejects; publishing assigns the next version number;
  - editing content sends a submitted/rejected draft back to "draft".
*/
create function private.calendar_version_workflow()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  is_admin boolean := (select private.has_role(array['admin']));
begin
  if old.status = 'published' then
    raise exception 'published calendar versions cannot be changed' using errcode = '42501';
  end if;
  if new.status in ('published', 'rejected') and new.status is distinct from old.status and not is_admin then
    raise exception 'only the admin can publish or reject a calendar version' using errcode = '42501';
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

revoke execute on function private.calendar_version_workflow() from public, anon, authenticated;

create trigger calendar_versions_workflow
  before update on public.calendar_versions
  for each row execute function private.calendar_version_workflow();

-- ---------------------------------------------------------------------------
-- Audit log: written only by triggers and admin functions; staff can read it.
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'
);
create index audit_log_at_idx on public.audit_log (at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create policy "audit: staff read" on public.audit_log
  for select to authenticated
  using ((select private.has_role(array['admin', 'editor'])));

/* SECURITY DEFINER: callers cannot insert into audit_log themselves. Not executable by API roles. */
create function private.audit_calendar_version()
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
  insert into public.audit_log (actor, action, entity, entity_id, details)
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
    )
  );
  return null;
end;
$$;

revoke execute on function private.audit_calendar_version() from public, anon, authenticated;

create trigger calendar_versions_audit
  after insert or update or delete on public.calendar_versions
  for each row execute function private.audit_calendar_version();

-- ---------------------------------------------------------------------------
-- Role management (admin only). Changes take effect when the user's token refreshes.
-- SECURITY DEFINER is needed to write auth.users. The body checks the caller is an
-- admin first; it lives in `private` and is reached only through the checked wrapper.
-- ---------------------------------------------------------------------------

create function private.set_user_role(target_email text, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if not (select private.has_role(array['admin'])) then
    raise exception 'only the admin can change roles' using errcode = '42501';
  end if;
  if new_role is not null and new_role not in ('editor', 'admin') then
    raise exception 'role must be editor, admin or null' using errcode = '22023';
  end if;
  select u.id into target from auth.users u where lower(u.email) = lower(trim(target_email));
  if target is null then
    raise exception 'no user with that email has signed in yet' using errcode = 'P0002';
  end if;
  if target = (select auth.uid()) and new_role is distinct from 'admin' then
    raise exception 'you cannot remove your own admin role' using errcode = '42501';
  end if;
  update auth.users
     set raw_app_meta_data = case
           when new_role is null then coalesce(raw_app_meta_data, '{}'::jsonb) - 'role'
           else coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', new_role)
         end
   where id = target;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), 'role.set', 'user', target::text, jsonb_build_object('role', new_role));
end;
$$;

revoke execute on function private.set_user_role(text, text) from public, anon;
grant execute on function private.set_user_role(text, text) to authenticated;

create function public.set_user_role(target_email text, new_role text)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.set_user_role(target_email, new_role)
$$;

revoke execute on function public.set_user_role(text, text) from public, anon;
grant execute on function public.set_user_role(text, text) to authenticated;

/* Staff list for the admin screen: email and role only. */
create function private.list_staff()
returns table (email text, role text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.has_role(array['admin'])) then
    raise exception 'only the admin can list staff' using errcode = '42501';
  end if;
  return query
    select u.email::text, u.raw_app_meta_data ->> 'role'
      from auth.users u
     where u.raw_app_meta_data ->> 'role' in ('admin', 'editor')
     order by 2, 1;
end;
$$;

revoke execute on function private.list_staff() from public, anon;
grant execute on function private.list_staff() to authenticated;

create function public.list_staff()
returns table (email text, role text)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.list_staff()
$$;

revoke execute on function public.list_staff() from public, anon;
grant execute on function public.list_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- Official PDFs: public bucket (anyone can read), staff upload.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calendar-pdfs', 'calendar-pdfs', true, 10485760, array['application/pdf'])
on conflict (id) do nothing;

create policy "calendar pdfs: staff upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'calendar-pdfs' and (select private.has_role(array['admin', 'editor'])));

create policy "calendar pdfs: staff replace" on storage.objects
  for update to authenticated
  using (bucket_id = 'calendar-pdfs' and (select private.has_role(array['admin', 'editor'])))
  with check (bucket_id = 'calendar-pdfs' and (select private.has_role(array['admin', 'editor'])));

create policy "calendar pdfs: staff read for upsert" on storage.objects
  for select to authenticated
  using (bucket_id = 'calendar-pdfs' and (select private.has_role(array['admin', 'editor'])));

-- ---------------------------------------------------------------------------
-- Seed: data/calendars/uiu-263.json is published version 1.
-- Generated by scripts/seed-calendar-sql.mjs; keep them in step.
-- ---------------------------------------------------------------------------

insert into public.institutions (id, name, short_name)
values ('uiu', 'United International University', 'UIU')
on conflict (id) do nothing;

insert into public.trimesters (id, institution_id, code, name)
values ('uiu-263', 'uiu', '263', 'Fall 2026')
on conflict (id) do nothing;

insert into public.calendar_versions (trimester_id, status, version, content, note, published_at, created_by)
select 'uiu-263', 'published', 1, '{"classesStart":"2026-10-27","classesEnd":"2027-01-20","rules":[{"id":"h-2026-11-07","type":"HOLIDAY","title":"National Revolution and Solidarity Day","start":"2026-11-07"},{"id":"h-2026-12-16","type":"HOLIDAY","title":"Victory Day","start":"2026-12-16"},{"id":"h-2026-12-25","type":"HOLIDAY","title":"Christmas Day","start":"2026-12-25"},{"id":"h-2027-01-24","type":"HOLIDAY","title":"Shab-e-Barat","start":"2027-01-24","tentative":true,"note":"Subject to the appearance of the moon"},{"id":"mid","type":"EXAM_WINDOW","exam":"MID","title":"Mid-term exams","start":"2026-12-05","end":"2026-12-12"},{"id":"susp","type":"SUSPENSION","title":"Classes suspended","start":"2027-01-21","end":"2027-01-24"},{"id":"final","type":"EXAM_WINDOW","exam":"FINAL","title":"Final exams","start":"2027-01-25","end":"2027-02-01"},{"id":"m-2026-11-05","type":"MAKEUP_DAY","date":"2026-11-05","weekday":"SAT","title":"Regular Saturday class (online)"},{"id":"m-2026-11-12","type":"MAKEUP_DAY","date":"2026-11-12","weekday":"SAT","title":"Regular Saturday class (online)"},{"id":"m-2026-11-26","type":"MAKEUP_DAY","date":"2026-11-26","weekday":"SUN","title":"Regular Sunday class (online)"},{"id":"m-2026-12-17","type":"MAKEUP_DAY","date":"2026-12-17","weekday":"WED","title":"Regular Wednesday class (online)"},{"id":"m-2026-12-31","type":"MAKEUP_DAY","date":"2026-12-31","weekday":"SAT","title":"Regular Saturday class (online)"}],"events":[{"id":"e-begin","kind":"ACADEMIC","title":"Classes begin","start":"2026-10-27"},{"id":"e-drop100","kind":"ACADEMIC","title":"Last day to drop with 100% adjustable refund","start":"2026-10-31"},{"id":"e-gradechange","kind":"ACADEMIC","title":"Last day to apply for grade change (Summer 2026)","start":"2026-11-04"},{"id":"e-drop50","kind":"ACADEMIC","title":"Last day to drop with 50% adjustable refund","start":"2026-11-08","note":"Also the last day of grade submission for project/thesis/internship"},{"id":"e-lateadvising","kind":"ACADEMIC","title":"Last day of advising and registration with fine (Tk. 500)","start":"2026-11-09"},{"id":"e-inst1","kind":"PAYMENT","title":"1st installment deadline (40%)","start":"2026-11-22","note":"Tk. 500 fine if 40% of tuition and trimester fee is not paid"},{"id":"e-inst2","kind":"PAYMENT","title":"2nd installment deadline (70%)","start":"2026-12-15","note":"Tk. 500 fine if 70% of tuition and trimester fee is not paid"},{"id":"e-withdraw","kind":"ACADEMIC","title":"Last day of course withdrawal","start":"2026-12-23"},{"id":"e-inst3","kind":"PAYMENT","title":"3rd installment deadline (100%)","start":"2027-01-13","note":"Tk. 500 fine if 100% of tuition and trimester fee is not paid"},{"id":"e-grades","kind":"ACADEMIC","title":"Last day of grade submission","start":"2027-02-04"}],"source":"Revised Academic Calendar_263_26.10.26.pdf (hand-entered)"}'::jsonb,
       'Initial calendar from the official PDF', '2026-10-26T00:00:00+06:00', null
where not exists (
  select 1 from public.calendar_versions where trimester_id = 'uiu-263' and version = 1
);
