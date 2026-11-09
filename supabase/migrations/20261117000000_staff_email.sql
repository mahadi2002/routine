-- Staff email: staff write to students and to staff at their own rank or below.
--   super admin → everyone; admin → students, reps, admins; rep → students, reps.
-- The database decides who may send to whom and who receives it; the staff-email function only delivers what was
-- recorded here. Every send is written to the audit log. Students can turn these emails off.

create table public.email_opt_outs (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.email_opt_outs enable row level security;
create policy "email opt-outs: own row" on public.email_opt_outs for select to authenticated using (user_id = (select auth.uid()));
create policy "email opt-outs: add own" on public.email_opt_outs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "email opt-outs: remove own" on public.email_opt_outs for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.email_opt_outs from anon;
grant select, insert, delete on public.email_opt_outs to authenticated;

create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  -- on delete set null: the record of what was sent outlives the sender's account.
  sender uuid references auth.users (id) on delete set null,
  sender_role text not null check (sender_role in ('super_admin', 'admin', 'rep')),
  roles text[] not null,
  programme_id text,
  intake text,
  subject text not null check (char_length(subject) between 3 and 150),
  body text not null check (char_length(body) between 3 and 5000),
  recipients integer not null,
  sent integer not null default 0,
  failed integer not null default 0,
  status text not null default 'sending' check (status in ('sending', 'done', 'failed')),
  created_at timestamptz not null default now()
);
alter table public.email_campaigns enable row level security;
revoke all on public.email_campaigns from anon, authenticated;
create index email_campaigns_sender_recent on public.email_campaigns (sender, created_at desc);

/* Rank of an audience: students are below every staff role. */
create function private.audience_rank(r text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case r when 'student' then 0 else private.role_rank(r) end
$$;
revoke execute on function private.audience_rank(text) from public, anon, authenticated;

/*
 * Who an email reaches. Students are accounts with no staff row (an expired staff member is neither: they have no
 * planner and no console) who haven't opted out; programme and intake narrow students only. The sender is left out.
 */
create function private.email_audience(sender_id uuid, target_roles text[], programme text, intake_code text)
returns table (user_id uuid, email text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text, 'student'
    from auth.users u
    join public.profiles p on p.user_id = u.id
   where 'student' = any (target_roles)
     and u.email is not null
     and u.id is distinct from sender_id
     and not exists (select 1 from public.staff s where s.user_id = u.id)
     and not exists (select 1 from public.email_opt_outs o where o.user_id = u.id)
     and (programme is null or p.programme_id = programme)
     and (intake_code is null or p.intake = intake_code)
  union all
  select u.id, u.email::text, s.role
    from public.staff s
    join auth.users u on u.id = s.user_id
   where s.role = any (target_roles)
     and u.email is not null
     and u.id is distinct from sender_id
     and (s.expires_at is null or s.expires_at > now())
$$;
revoke execute on function private.email_audience(uuid, text[], text, text) from public, anon, authenticated;

/* Staff with two-step sign-in, sending only to roles at or below their own. Returns the sender's role. */
create function private.email_check(target_roles text[])
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me text := private.my_role();
  r text;
begin
  if me is null then raise exception 'Staff only, with two-step sign-in.' using errcode = '42501'; end if;
  if coalesce(array_length(target_roles, 1), 0) = 0 then raise exception 'Choose who to send it to.' using errcode = 'P0001'; end if;
  foreach r in array target_roles loop
    if r not in ('student', 'rep', 'admin', 'super_admin') then raise exception 'Unknown group.' using errcode = '22023'; end if;
    if private.audience_rank(r) > private.role_rank(me) then raise exception 'You can only email people at your rank or below.' using errcode = '42501'; end if;
  end loop;
  return me;
end;
$$;
revoke execute on function private.email_check(text[]) from public, anon;
grant execute on function private.email_check(text[]) to authenticated;

create function private.email_preview(target_roles text[], programme text default null, intake_code text default null)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.email_check(target_roles);
  return (select count(*) from private.email_audience((select auth.uid()), target_roles, nullif(programme, ''), nullif(intake_code, '')));
end;
$$;
revoke execute on function private.email_preview(text[], text, text) from public, anon;
grant execute on function private.email_preview(text[], text, text) to authenticated;

/* Records a send, within a daily limit per sender, and logs it. Delivery follows in the staff-email function. */
create function private.email_create(target_roles text[], programme text, intake_code text, subj text, msg text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := private.email_check(target_roles);
  uid uuid := (select auth.uid());
  prog text := nullif(programme, '');
  code text := nullif(intake_code, '');
  how_many integer;
  out uuid;
begin
  if char_length(btrim(coalesce(subj, ''))) not between 3 and 150 then raise exception 'The subject must be 3 to 150 characters.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(msg, ''))) not between 3 and 5000 then raise exception 'The message must be 3 to 5,000 characters.' using errcode = 'P0001'; end if;
  if (select count(*) from public.email_campaigns c where c.sender = uid and c.created_at > now() - interval '24 hours')
     >= (case me when 'super_admin' then 30 when 'admin' then 10 else 3 end) then
    raise exception 'You have reached today''s limit for sending email. Try again tomorrow.' using errcode = 'P0001';
  end if;
  select count(*) into how_many from private.email_audience(uid, target_roles, prog, code);
  if how_many = 0 then raise exception 'Nobody matches that choice.' using errcode = 'P0001'; end if;
  insert into public.email_campaigns (sender, sender_role, roles, programme_id, intake, subject, body, recipients)
  values (uid, me, target_roles, prog, code, btrim(subj), btrim(msg), how_many)
  returning id into out;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values (uid, 'email.sent', 'email', out::text,
          jsonb_build_object('roles', target_roles, 'programme', prog, 'intake', code, 'subject', btrim(subj), 'recipients', how_many));
  return out;
end;
$$;
revoke execute on function private.email_create(text[], text, text, text, text) from public, anon;
grant execute on function private.email_create(text[], text, text, text, text) to authenticated;

/* Sent email: admins and the super admin see all of it, reps their own. Never lists recipients. */
create function private.email_history()
returns table (id uuid, sender_email text, subject text, roles text[], programme_id text, intake text, recipients integer, sent integer, failed integer, status text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me text := private.my_role();
begin
  if me is null then raise exception 'Staff only, with two-step sign-in.' using errcode = '42501'; end if;
  return query
    select c.id, u.email::text, c.subject, c.roles, c.programme_id, c.intake, c.recipients, c.sent, c.failed, c.status, c.created_at
      from public.email_campaigns c
      left join auth.users u on u.id = c.sender
     where me <> 'rep' or c.sender = (select auth.uid())
     order by c.created_at desc
     limit 50;
end;
$$;
revoke execute on function private.email_history() from public, anon;
grant execute on function private.email_history() to authenticated;

/* For the staff-email function only: the campaign and its audience, worked out afresh at the sender's recorded role. */
create function private.email_recipients(campaign uuid)
returns table (email text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.email
    from public.email_campaigns c
    cross join lateral private.email_audience(c.sender, c.roles, c.programme_id, c.intake) a
   where c.id = campaign and c.status = 'sending'
$$;
revoke execute on function private.email_recipients(uuid) from public, anon, authenticated;
grant execute on function private.email_recipients(uuid) to service_role;

create function private.email_finish(campaign uuid, sent_count integer, failed_count integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.email_campaigns
     set sent = sent_count, failed = failed_count, status = case when sent_count = 0 then 'failed' else 'done' end
   where id = campaign
$$;
revoke execute on function private.email_finish(uuid, integer, integer) from public, anon, authenticated;
grant execute on function private.email_finish(uuid, integer, integer) to service_role;

create function public.email_preview(target_roles text[], programme text default null, intake_code text default null)
returns integer language sql stable set search_path = '' as $$ select private.email_preview(target_roles, programme, intake_code) $$;
revoke execute on function public.email_preview(text[], text, text) from public, anon;
grant execute on function public.email_preview(text[], text, text) to authenticated;

create function public.email_create(target_roles text[], programme text, intake_code text, subj text, msg text)
returns uuid language sql set search_path = '' as $$ select private.email_create(target_roles, programme, intake_code, subj, msg) $$;
revoke execute on function public.email_create(text[], text, text, text, text) from public, anon;
grant execute on function public.email_create(text[], text, text, text, text) to authenticated;

create function public.email_history()
returns table (id uuid, sender_email text, subject text, roles text[], programme_id text, intake text, recipients integer, sent integer, failed integer, status text, created_at timestamptz)
language sql stable set search_path = '' as $$ select * from private.email_history() $$;
revoke execute on function public.email_history() from public, anon;
grant execute on function public.email_history() to authenticated;

create function public.email_recipients(campaign uuid)
returns table (email text) language sql stable set search_path = '' as $$ select * from private.email_recipients(campaign) $$;
revoke execute on function public.email_recipients(uuid) from public, anon, authenticated;
grant execute on function public.email_recipients(uuid) to service_role;

create function public.email_finish(campaign uuid, sent_count integer, failed_count integer)
returns void language sql set search_path = '' as $$ select private.email_finish(campaign, sent_count, failed_count) $$;
revoke execute on function public.email_finish(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.email_finish(uuid, integer, integer) to service_role;
