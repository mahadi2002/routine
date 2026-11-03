-- Official per-section data staff enter each term once UIU announces it (update 7):
-- 1. Exam routines (mid-terms and finals) per calendar series and trimester. Calendar staff of that series draft them;
--    its admins publish. Students read published ones and add their own exams to their calendar.
-- 2. Offered sections of a trimester, imported by catalog admins as verified section templates (the same templates
--    students pick from when they add a course), through one checked function.

create table public.exam_routines (
  id uuid primary key default gen_random_uuid(),
  trimester_id text not null check (trimester_id ~ '^[a-z]+-\d{3}(-[a-z][a-z-]*)?$'),
  exam text not null check (exam in ('mid', 'final')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  -- [{code, section, date, start, end, room}], as read by src/engine/routines.ts.
  rows jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) <= 3000),
  note text check (char_length(note) <= 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  unique (trimester_id, exam)
);
alter table public.exam_routines enable row level security;
revoke all on public.exam_routines from anon, authenticated;
grant select on public.exam_routines to authenticated;
grant insert (trimester_id, exam, rows, note), update (rows, note, status), delete on public.exam_routines to authenticated;

create policy "exam routines: students read published; series staff read all" on public.exam_routines for select to authenticated
  using (status = 'published' or (select private.can('calendar', private.calendar_series(trimester_id), 'rep')));
create policy "exam routines: series staff draft" on public.exam_routines for insert to authenticated
  with check ((select private.can('calendar', private.calendar_series(trimester_id), 'rep')) and status = 'draft');
create policy "exam routines: series staff edit" on public.exam_routines for update to authenticated
  using ((select private.can('calendar', private.calendar_series(trimester_id), 'rep')))
  with check ((select private.can('calendar', private.calendar_series(trimester_id), 'rep')));
create policy "exam routines: series admins delete" on public.exam_routines for delete to authenticated
  using ((select private.can('calendar', private.calendar_series(trimester_id), 'admin')));

/* Publishing is for the series' admins; editing a published routine sends it back to draft unless an admin does it. */
create function private.exam_routine_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin boolean := private.can('calendar', private.calendar_series(new.trimester_id), 'admin');
begin
  if new.status = 'published' and (old.status is distinct from 'published' or new.rows is distinct from old.rows) and not admin then
    raise exception 'Only an admin for this calendar can publish an exam routine.' using errcode = '42501';
  end if;
  if new.status = 'published' and old.status is distinct from 'published' then new.published_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger exam_routine_workflow before update on public.exam_routines for each row execute function private.exam_routine_workflow();

create function private.audit_exam_routine()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r public.exam_routines := coalesce(new, old);
begin
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()),
          case when tg_op = 'INSERT' then 'exams.draft' when tg_op = 'DELETE' then 'exams.deleted'
               when new.status = 'published' and old.status <> 'published' then 'exams.published' else 'exams.edited' end,
          'exam_routine', r.id::text,
          jsonb_build_object('trimester', r.trimester_id, 'exam', r.exam, 'rows', jsonb_array_length(r.rows)),
          'calendar', private.calendar_series(r.trimester_id));
  return null;
end;
$$;
create trigger audit_exam_routine after insert or update or delete on public.exam_routines for each row execute function private.audit_exam_routine();

/*
  Imports a trimester's offered sections as verified templates: [{code, section, title, kind, teacher, sessions}].
  Existing templates for the same course and section are replaced. Catalog admins only. Returns how many were saved.
*/
create function public.offered_sections_import(trimester text, items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  if not private.can('area', 'catalog', 'admin') then
    raise exception 'Only a programmes-and-courses admin can import offered sections.' using errcode = '42501';
  end if;
  if trimester !~ '^[a-z]+-\d{3}(-[a-z][a-z-]*)?$' then
    raise exception 'That isn''t a trimester id like uiu-271.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 3000 then
    raise exception 'Import between 1 and 3000 sections at a time.' using errcode = 'P0001';
  end if;
  -- Lets the template guard treat these rows as staff-verified (set only here; see below).
  perform set_config('routine.offered_import', 'on', true);
  insert into public.section_templates (trimester_id, course_code, section, kind, title, teacher, sessions, verified, created_by)
  select trimester, i ->> 'code', i ->> 'section', i ->> 'kind', i ->> 'title', nullif(i ->> 'teacher', ''), i -> 'sessions', true, (select auth.uid())
    from jsonb_array_elements(items) i
  on conflict (trimester_id, course_code, section) do update
    set kind = excluded.kind, title = excluded.title, teacher = excluded.teacher, sessions = excluded.sessions, verified = true, updated_at = now();
  get diagnostics n = row_count;
  perform set_config('routine.offered_import', '', true);
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), 'offered.imported', 'section_templates', trimester, jsonb_build_object('sections', n), 'area', 'catalog');
  return n;
end;
$$;
revoke execute on function public.offered_sections_import(text, jsonb) from public, anon;

/* The template guard as before, plus: rows written by offered_sections_import() stay verified. */
create or replace function private.guard_template_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  is_rep boolean := (select private.can('subject', private.subject_of(new.course_code), 'rep'))
    or coalesce(current_setting('routine.offered_import', true), '') = 'on';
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
grant execute on function public.offered_sections_import(text, jsonb) to authenticated;
