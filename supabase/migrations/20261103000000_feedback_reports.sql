-- Feedback and bug reports.
-- Students send a report (bug or feedback, a message, an optional screenshot) with the page and browser details they
-- were shown before sending. They read only their own reports and the replies to them. Admins and the super admin
-- (with a second factor) read every report, change its status and reply; reps don't handle reports. Everything below
-- is enforced here, whatever the app sends.

-- Who handles reports: admins and the super admin, on a session with a second factor.
create function private.handles_feedback()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(private.my_role() in ('super_admin', 'admin'), false)
$$;
revoke execute on function private.handles_feedback() from public;
grant execute on function private.handles_feedback() to authenticated;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------

create table public.feedback_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type text not null check (type in ('bug', 'feedback')),
  message text not null check (char_length(btrim(message)) between 10 and 2000),
  -- The app route it was sent from (e.g. "#/courses"), never a full URL with a query.
  page text not null default '' check (char_length(page) <= 200 and page !~ '[?]'),
  -- App version, browser, screen size and similar, as shown to the student before sending.
  context jsonb not null default '{}' check (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 4096),
  programme text check (programme is null or char_length(programme) <= 40),
  batch text check (batch is null or char_length(batch) <= 120),
  screenshot_path text check (screenshot_path is null or screenshot_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_reply_at timestamptz,
  -- When the student last opened it: a reply after this shows as new.
  seen_reply_at timestamptz
);
create index feedback_reports_user_idx on public.feedback_reports (user_id, created_at desc);
create index feedback_reports_inbox_idx on public.feedback_reports (status, created_at desc);

alter table public.feedback_reports enable row level security;
revoke all on public.feedback_reports from anon, authenticated;
grant select, insert on public.feedback_reports to authenticated;
grant update (status, seen_reply_at, screenshot_path) on public.feedback_reports to authenticated;

create policy "feedback: own reports, or all for those who handle them" on public.feedback_reports
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.handles_feedback()));

create policy "feedback: send as yourself" on public.feedback_reports
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'new' and last_reply_at is null);

create policy "feedback: the sender marks replies seen; handlers change the status" on public.feedback_reports
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.handles_feedback()))
  with check (user_id = (select auth.uid()) or (select private.handles_feedback()));

-- Rate limit and fixed fields on sending.
create function private.feedback_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_hour int;
  last_day int;
begin
  select count(*) filter (where created_at > now() - interval '1 hour'), count(*)
    into last_hour, last_day
    from public.feedback_reports
   where user_id = new.user_id and created_at > now() - interval '1 day';
  if last_hour >= 5 then
    raise exception 'You have sent 5 reports in the last hour. Please wait a while before sending another.' using errcode = 'P0001';
  end if;
  if last_day >= 20 then
    raise exception 'You have sent 20 reports today. Please try again tomorrow.' using errcode = 'P0001';
  end if;
  new.status := 'new';
  new.created_at := now();
  new.updated_at := now();
  new.last_reply_at := null;
  new.seen_reply_at := null;
  new.message := btrim(new.message);
  return new;
end;
$$;

create trigger feedback_reports_before_insert
  before insert on public.feedback_reports
  for each row execute function private.feedback_before_insert();

-- Who may change what: the sender only marks replies seen and attaches their screenshot once; handlers only change
-- the status.
create function private.feedback_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  handler boolean := (select private.handles_feedback());
begin
  if new.status is distinct from old.status and not handler then
    raise exception 'only the team can change a report''s status' using errcode = '42501';
  end if;
  if new.seen_reply_at is distinct from old.seen_reply_at and me is distinct from old.user_id then
    raise exception 'only the sender can mark replies as seen' using errcode = '42501';
  end if;
  if new.screenshot_path is distinct from old.screenshot_path
     and (me is distinct from old.user_id or old.screenshot_path is not null
          or new.screenshot_path is null or split_part(new.screenshot_path, '/', 1) <> old.user_id::text) then
    raise exception 'a screenshot can be added once, by the sender' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger feedback_reports_before_update
  before update on public.feedback_reports
  for each row execute function private.feedback_before_update();

create function private.feedback_audit_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    insert into public.audit_log (actor, action, entity, entity_id, details)
    values ((select auth.uid()), 'feedback.status', 'feedback_report', new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return null;
end;
$$;

create trigger feedback_reports_audit
  after update of status on public.feedback_reports
  for each row execute function private.feedback_audit_status();

-- ---------------------------------------------------------------------------
-- Replies (from the team only)
-- ---------------------------------------------------------------------------

create table public.feedback_replies (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.feedback_reports (id) on delete cascade,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index feedback_replies_report_idx on public.feedback_replies (report_id, created_at);

alter table public.feedback_replies enable row level security;
revoke all on public.feedback_replies from anon, authenticated;
grant select, insert on public.feedback_replies to authenticated;

create policy "feedback replies: on your own reports, or all for those who handle them" on public.feedback_replies
  for select to authenticated
  using (
    (select private.handles_feedback())
    or exists (select 1 from public.feedback_reports r where r.id = report_id and r.user_id = (select auth.uid()))
  );

create policy "feedback replies: the team replies as itself" on public.feedback_replies
  for insert to authenticated
  with check ((select private.handles_feedback()) and author_id = (select auth.uid()));

create function private.feedback_after_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.feedback_reports set last_reply_at = new.created_at where id = new.report_id;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values (new.author_id, 'feedback.reply', 'feedback_report', new.report_id::text, '{}'::jsonb);
  return null;
end;
$$;

create trigger feedback_replies_after_insert
  after insert on public.feedback_replies
  for each row execute function private.feedback_after_reply();

-- ---------------------------------------------------------------------------
-- Screenshots: private bucket, 2 MB, PNG/JPEG/WebP, one folder per sender (<uid>/<report id>.<ext>).
-- Senders upload once and read their own; handlers read all. Nobody replaces or deletes one through the API.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback-screenshots', 'feedback-screenshots', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "feedback screenshots: sender uploads to their folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'feedback-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "feedback screenshots: sender or handlers read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'feedback-screenshots'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.handles_feedback()))
  );
