-- Feedback workflow (update 6): students follow up on their reports and reopen resolved or closed ones; reports are
-- assigned to a team member; the team keeps internal notes students never see. Everything is audited.

alter table public.feedback_reports
  add column assigned_to uuid references auth.users (id) on delete set null,
  add column reopened_count integer not null default 0,
  -- When the student last added a message: the inbox shows it as new for the team.
  add column last_student_at timestamptz;
create index feedback_reports_assigned_idx on public.feedback_reports (assigned_to, status);
grant update (assigned_to) on public.feedback_reports to authenticated;

alter table public.feedback_replies add column from_student boolean not null default false;

/* Whether this account handles reports (an active admin or the super admin). Used to check who can be assigned. */
create function private.is_feedback_handler(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff s
     where s.user_id = uid and s.role in ('super_admin', 'admin') and (s.expires_at is null or s.expires_at > now())
  )
$$;
revoke execute on function private.is_feedback_handler(uuid) from public, anon;
grant execute on function private.is_feedback_handler(uuid) to authenticated;

create or replace function private.feedback_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  handler boolean := (select private.handles_feedback());
  -- Set only inside public.feedback_follow_up(), which checks the sender itself.
  follow_up boolean := coalesce(current_setting('routine.feedback_follow_up', true), '') = 'on';
begin
  if new.status is distinct from old.status and not (handler or follow_up) then
    raise exception 'only the team can change a report''s status' using errcode = '42501';
  end if;
  if (new.reopened_count, new.last_student_at) is distinct from (old.reopened_count, old.last_student_at) and not follow_up then
    raise exception 'only the sender''s follow-up changes this' using errcode = '42501';
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    if not handler then
      raise exception 'only the team can assign a report' using errcode = '42501';
    end if;
    if new.assigned_to is not null and not private.is_feedback_handler(new.assigned_to) then
      raise exception 'Reports can be assigned only to admins.' using errcode = 'P0001';
    end if;
  end if;
  if new.seen_reply_at is distinct from old.seen_reply_at and me is distinct from old.user_id then
    raise exception 'only the sender can mark replies as seen' using errcode = '42501';
  end if;
  if new.screenshot_path is distinct from old.screenshot_path
     and (me is distinct from old.user_id or old.screenshot_path is not null
          or new.screenshot_path is null or split_part(new.screenshot_path, '/', 1) <> old.user_id::text) then
    raise exception 'a screenshot can be added once, by the sender' using errcode = '42501';
  end if;
  if new.status is distinct from old.status or new.assigned_to is distinct from old.assigned_to then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create or replace function private.feedback_audit_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    insert into public.audit_log (actor, action, entity, entity_id, details)
    values ((select auth.uid()),
            case when new.reopened_count > old.reopened_count then 'feedback.reopened' else 'feedback.status' end,
            'feedback_report', new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.audit_log (actor, action, entity, entity_id, details)
    values ((select auth.uid()), 'feedback.assigned', 'feedback_report', new.id::text,
            jsonb_build_object('to', (select u.email from auth.users u where u.id = new.assigned_to)));
  end if;
  return null;
end;
$$;
drop trigger feedback_reports_audit on public.feedback_reports;
create trigger feedback_reports_audit
  after update of status, assigned_to on public.feedback_reports
  for each row execute function private.feedback_audit_status();

-- A team reply marks the report as answered; a student's message marks it for the team instead.
create or replace function private.feedback_after_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.from_student then
    update public.feedback_reports set last_student_at = new.created_at where id = new.report_id;
  else
    update public.feedback_reports set last_reply_at = new.created_at where id = new.report_id;
    insert into public.audit_log (actor, action, entity, entity_id, details)
    values (new.author_id, 'feedback.reply', 'feedback_report', new.report_id::text, '{}'::jsonb);
  end if;
  return null;
end;
$$;

-- The team's insert policy stays as it was (team only, never marked as from the student).
drop policy "feedback replies: the team replies as itself" on public.feedback_replies;
create policy "feedback replies: the team replies as itself" on public.feedback_replies
  for insert to authenticated
  with check ((select private.handles_feedback()) and author_id = (select auth.uid()) and not from_student);

/*
  The sender adds a message to their report. On a resolved or closed report this reopens it (back to "in progress"
  when someone is assigned, else "new"), within 30 days of its last change; after that, a new report is needed.
*/
create function public.feedback_follow_up(report uuid, body text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  r public.feedback_reports;
  next_status text;
begin
  select * into r from public.feedback_reports where id = report;
  if r.id is null or r.user_id is distinct from me then
    raise exception 'No such report.' using errcode = 'P0002';
  end if;
  if char_length(btrim(coalesce(body, ''))) not between 1 and 2000 then
    raise exception 'Write a message of up to 2000 characters.' using errcode = 'P0001';
  end if;
  if not private.hit('feedback-follow-up:' || me::text, 10, interval '1 day') then
    raise exception 'You have added 10 messages today. Please try again tomorrow.' using errcode = 'P0001';
  end if;
  next_status := r.status;
  if r.status in ('resolved', 'closed') then
    if r.updated_at < now() - interval '30 days' then
      raise exception 'This report was closed more than 30 days ago. Please send a new report.' using errcode = 'P0001';
    end if;
    next_status := case when r.assigned_to is null then 'new' else 'in_progress' end;
  end if;
  perform set_config('routine.feedback_follow_up', 'on', true);
  update public.feedback_reports
     set status = next_status,
         reopened_count = reopened_count + case when next_status <> r.status then 1 else 0 end
   where id = r.id;
  insert into public.feedback_replies (report_id, author_id, body, from_student) values (r.id, me, btrim(body), true);
  perform set_config('routine.feedback_follow_up', '', true);
  return next_status;
end;
$$;
revoke execute on function public.feedback_follow_up(uuid, text) from public, anon;
grant execute on function public.feedback_follow_up(uuid, text) to authenticated;

/* Admins who can be assigned a report, for the inbox's assignee list (handlers only). */
create function public.feedback_handlers()
returns table (user_id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.handles_feedback() then
    raise exception 'only the team can see this' using errcode = '42501';
  end if;
  return query
    select s.user_id, u.email::text from public.staff s join auth.users u on u.id = s.user_id
     where s.role in ('super_admin', 'admin') and (s.expires_at is null or s.expires_at > now())
     order by u.email;
end;
$$;
revoke execute on function public.feedback_handlers() from public, anon;
grant execute on function public.feedback_handlers() to authenticated;

-- ---------------------------------------------------------------------------
-- Internal notes: the team only. Students never see them; they can't be edited or deleted.
-- ---------------------------------------------------------------------------

create table public.feedback_notes (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.feedback_reports (id) on delete cascade,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index feedback_notes_report_idx on public.feedback_notes (report_id, created_at);
alter table public.feedback_notes enable row level security;
revoke all on public.feedback_notes from anon, authenticated;
grant select, insert on public.feedback_notes to authenticated;

create policy "feedback notes: the team reads" on public.feedback_notes
  for select to authenticated using ((select private.handles_feedback()));
create policy "feedback notes: the team writes as itself" on public.feedback_notes
  for insert to authenticated with check ((select private.handles_feedback()) and author_id = (select auth.uid()));

create function private.feedback_audit_note()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values (new.author_id, 'feedback.note', 'feedback_report', new.report_id::text, '{}'::jsonb);
  return null;
end;
$$;
create trigger feedback_notes_audit after insert on public.feedback_notes for each row execute function private.feedback_audit_note();
