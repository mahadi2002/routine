-- Admin features, releases 2 and 3 (owner decisions 4–5 Nov 2026, AUDIT-PLAN §7):
--   F6  force sign-out           F7  reset a staff member's two-step sign-in (super admin)
--   F8  send a password reset    F9  release a username; reserve names (super admin)
--   F10 site notice and maintenance mode     F11 pause sign-ups; block addresses (super admin)
--   F12 feature switches         F13 usage counts (no per-student tracking)
--   F14 audit log export, logged F15 students' data requests, tracked with due dates
-- Every action is written to the audit log. Nothing here can read a student's (encrypted) routine.

-- ---------------------------------------------------------------------------
-- Site settings: public to read (the app shows the notice before sign-in), the super admin writes.
-- ---------------------------------------------------------------------------

create table public.site_settings (
  key text primary key check (key in ('notice', 'maintenance', 'signups', 'features')),
  value jsonb not null,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
create policy "site settings: everyone reads" on public.site_settings for select to anon, authenticated using (true);
revoke insert, update, delete on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
insert into public.site_settings (key, value) values
  ('notice', '{"text": "", "starts_at": null, "ends_at": null}'),
  ('maintenance', '{"on": false, "message": ""}'),
  ('signups', '{"paused": false}'),
  ('features', '{"push": true, "feedback_screenshots": true, "offered_sections": true}');

create function private.site(k text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.value from public.site_settings s where s.key = k
$$;
revoke execute on function private.site(text) from public, anon, authenticated;

/* Changes one setting (super admin), after checking its shape. */
create function public.site_set(k text, v jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin changes site settings.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) is distinct from 'object' then raise exception 'Settings must be an object.' using errcode = '22023'; end if;
  case k
    when 'notice' then
      if char_length(coalesce(v ->> 'text', '')) > 300 then raise exception 'Keep the notice to 300 characters.' using errcode = 'P0001'; end if;
      if (v ->> 'starts_at') is not null and (v ->> 'ends_at') is not null and (v ->> 'ends_at')::timestamptz <= (v ->> 'starts_at')::timestamptz then
        raise exception 'The notice must end after it starts.' using errcode = 'P0001';
      end if;
      v := jsonb_build_object('text', btrim(coalesce(v ->> 'text', '')), 'starts_at', v -> 'starts_at', 'ends_at', v -> 'ends_at');
    when 'maintenance' then
      if jsonb_typeof(v -> 'on') is distinct from 'boolean' then raise exception 'Say whether maintenance is on.' using errcode = '22023'; end if;
      if char_length(coalesce(v ->> 'message', '')) > 300 then raise exception 'Keep the message to 300 characters.' using errcode = 'P0001'; end if;
      v := jsonb_build_object('on', (v ->> 'on')::boolean, 'message', btrim(coalesce(v ->> 'message', '')));
    when 'signups' then
      if jsonb_typeof(v -> 'paused') is distinct from 'boolean' then raise exception 'Say whether sign-ups are paused.' using errcode = '22023'; end if;
      v := jsonb_build_object('paused', (v ->> 'paused')::boolean);
    when 'features' then
      if exists (select 1 from jsonb_each(v) e where e.key not in ('push', 'feedback_screenshots', 'offered_sections') or jsonb_typeof(e.value) <> 'boolean') then
        raise exception 'Unknown feature switch.' using errcode = '22023';
      end if;
      v := (select s.value from public.site_settings s where s.key = 'features') || v;
    else
      raise exception 'Unknown setting.' using errcode = '22023';
  end case;
  update public.site_settings set value = v, updated_by = (select auth.uid()), updated_at = now() where key = k;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), 'site.' || k, 'site', k, v);
end;
$$;

-- ---------------------------------------------------------------------------
-- F11: sign-ups. Paused: no new accounts (allowlisted addresses still can). Blocked addresses: never.
-- ---------------------------------------------------------------------------

create table private.signup_blocklist (
  email text primary key check (email = lower(email)),
  note text,
  added_by uuid,
  added_at timestamptz not null default now()
);

create or replace function private.guard_account_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare allowed boolean;
begin
  if (tg_op = 'INSERT' or new.email is distinct from old.email) and new.email is not null then
    allowed := exists (select 1 from private.signup_allowlist a where a.email = lower(new.email));
    if exists (select 1 from private.signup_blocklist b where b.email = lower(new.email)) then
      raise exception 'This email address can''t be used for রুটিন.' using errcode = 'P0001';
    end if;
    if not private.is_uiu_email(new.email) and not allowed then
      raise exception 'Use your UIU email address (ending in uiu.ac.bd).' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' and not allowed and coalesce((private.site('signups') ->> 'paused')::boolean, false) then
      raise exception 'New sign-ups are paused for now. Please try again later.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create function public.signup_block(target_email text, blocked boolean, why text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare e text := lower(btrim(coalesce(target_email, '')));
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin blocks addresses.' using errcode = '42501';
  end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a whole email address.' using errcode = 'P0001'; end if;
  if blocked then
    if char_length(btrim(coalesce(why, ''))) < 3 then raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001'; end if;
    insert into private.signup_blocklist (email, note, added_by) values (e, btrim(why), (select auth.uid()))
    on conflict (email) do update set note = excluded.note;
  else
    delete from private.signup_blocklist where email = e;
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), case when blocked then 'signup.blocked' else 'signup.unblocked' end, 'email', e, jsonb_build_object('reason', nullif(btrim(coalesce(why, '')), '')));
end;
$$;

/* The allow and block lists, for the super admin. */
create function public.signup_lists()
returns table (list text, email text, note text, added_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin sees these lists.' using errcode = '42501';
  end if;
  return query
    select 'allowed'::text, a.email, a.note, a.added_at from private.signup_allowlist a
    union all
    select 'blocked'::text, b.email, b.note, b.added_at from private.signup_blocklist b
    order by 1, 2;
end;
$$;

-- Adding to the allowlist is now audited too (same signature as before).
create or replace function public.signup_allow(target_email text, allowed boolean, why text default null)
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
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), case when allowed then 'signup.allowed' else 'signup.unallowed' end, 'email', lower(trim(target_email)), jsonb_build_object('reason', why));
end;
$$;

-- ---------------------------------------------------------------------------
-- F6–F9: account actions.
-- ---------------------------------------------------------------------------

/* An account staff may act on: the caller isn't acting on themself or the super admin; staff accounts only by the super admin. */
create function private.actionable(target uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare e text; r text;
begin
  select u.email::text into e from auth.users u where u.id = target;
  if e is null then raise exception 'No such account.' using errcode = 'P0001'; end if;
  if target = (select auth.uid()) then raise exception 'Not on your own account.' using errcode = '42501'; end if;
  r := private.staff_role_of(target);
  if r = 'super_admin' then raise exception 'Not on the super admin''s account.' using errcode = '42501'; end if;
  if r is not null and not private.is_super_admin() then
    raise exception 'That is a staff account: only the super admin can do this.' using errcode = '42501';
  end if;
  return e;
end;
$$;
revoke execute on function private.actionable(uuid) from public, anon, authenticated;

/* F6: signs an account out on every device (a lost phone, a shared computer). It can sign in again. */
create function public.people_sign_out(target uuid, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.sees_people() then raise exception 'Only a people admin can do this.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001'; end if;
  perform private.actionable(target);
  delete from auth.refresh_tokens where user_id = target::text;
  delete from auth.sessions where user_id = target;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), 'person.signed_out', 'user', target::text, jsonb_build_object('reason', btrim(why)), 'area', 'people');
end;
$$;

/* F8: records a password reset email before the app asks Supabase Auth to send it. Returns the address. Rate-limited. */
create function public.people_password_reset(target uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare e text;
begin
  if not private.sees_people() then raise exception 'Only a people admin can do this.' using errcode = '42501'; end if;
  e := private.actionable(target);
  if not private.hit('reset:' || target, 3, interval '1 hour') then
    raise exception 'A reset email was sent several times in the last hour. Wait before sending another.' using errcode = 'P0001';
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), 'person.password_reset_sent', 'user', target::text, '{}'::jsonb, 'area', 'people');
  return e;
end;
$$;

/* F9: frees an account's username (impersonation, abuse). The student picks a new one; the old one can be reserved. */
create function public.people_release_username(target uuid, why text, reserve boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare old text;
begin
  if not private.sees_people() then raise exception 'Only a people admin can do this.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001'; end if;
  if reserve and not private.is_super_admin() then raise exception 'Only the super admin reserves names.' using errcode = '42501'; end if;
  perform private.actionable(target);
  select p.username into old from public.profiles p where p.user_id = target;
  if old is null then raise exception 'This account has no username.' using errcode = 'P0001'; end if;
  update public.profiles set username = null, username_changed_at = null, updated_at = now() where user_id = target;
  delete from private.username_holds where user_id = target;
  if reserve then insert into private.reserved_usernames (name) values (old) on conflict do nothing; end if;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), 'person.username_released', 'user', target::text, jsonb_build_object('reason', btrim(why), 'username', old, 'reserved', reserve), 'area', 'people');
end;
$$;

/* F9: reserve a name so nobody can take it, or free a reserved name (super admin). */
create function public.username_reserve(name text, reserved boolean, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare clean text := lower(btrim(coalesce(name, '')));
begin
  if not private.is_super_admin() then raise exception 'Only the super admin reserves names.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001'; end if;
  if clean !~ '^[a-z][a-z0-9._]{2,29}$' then raise exception 'That isn''t a possible username.' using errcode = 'P0001'; end if;
  if reserved then
    if exists (select 1 from public.profiles p where p.username = clean) then
      raise exception 'Someone uses that name now. Release it from their account first.' using errcode = 'P0001';
    end if;
    insert into private.reserved_usernames (name) values (clean) on conflict do nothing;
  else
    delete from private.reserved_usernames where reserved_usernames.name = clean;
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), case when reserved then 'username.reserved' else 'username.freed' end, 'username', clean, jsonb_build_object('reason', btrim(why)));
end;
$$;

create function public.reserved_usernames_list()
returns table (name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then raise exception 'Only the super admin sees reserved names.' using errcode = '42501'; end if;
  return query select r.name from private.reserved_usernames r order by r.name;
end;
$$;

/* F7: clears a staff member's two-step sign-in (lost authenticator). They set it up again on their next sign-in. */
create function public.staff_reset_two_step(target uuid, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then raise exception 'Only the super admin resets two-step sign-in.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001'; end if;
  if target = (select auth.uid()) then raise exception 'Not on your own account.' using errcode = '42501'; end if;
  if private.staff_role_of(target) is null then raise exception 'That isn''t a staff account.' using errcode = 'P0001'; end if;
  delete from auth.mfa_factors where user_id = target;
  delete from auth.refresh_tokens where user_id = target::text;
  delete from auth.sessions where user_id = target;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), 'staff.two_step_reset', 'user', target::text, jsonb_build_object('reason', btrim(why)));
end;
$$;

-- ---------------------------------------------------------------------------
-- F13: usage counts for the super admin and admins. Aggregates only; nothing per student.
-- ---------------------------------------------------------------------------

create function public.staff_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.role_rank(private.my_role()) < 2 then raise exception 'Only admins see usage.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'accounts', (select count(*) from auth.users),
    'students', (select count(*) from auth.users u where not exists (select 1 from public.staff s where s.user_id = u.id)),
    'set_up', (select count(*) from public.profiles p where p.setup_complete),
    'active_7d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '30 days'),
    'new_7d', (select count(*) from auth.users u where u.created_at > now() - interval '7 days'),
    'by_programme', coalesce((select jsonb_object_agg(x.programme_id, x.n) from (select coalesce(p.programme_id, 'unknown') as programme_id, count(*) as n from public.profiles p group by 1) x), '{}'::jsonb),
    'by_intake', coalesce((select jsonb_object_agg(x.intake, x.n) from (select coalesce(p.intake, 'unknown') as intake, count(*) as n from public.profiles p group by 1) x), '{}'::jsonb),
    'push_devices', (select count(*) from public.push_subscriptions),
    'push_students', (select count(distinct x.user_id) from public.push_subscriptions x),
    'reports_open', (select count(*) from public.feedback_reports r where r.status in ('new', 'in_progress')),
    'records', (select count(*) from public.records),
    'storage_bytes', coalesce((select jsonb_object_agg(x.bucket_id, x.bytes) from (select o.bucket_id, sum(coalesce((o.metadata ->> 'size')::bigint, 0)) as bytes from storage.objects o group by 1) x), '{}'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- F14: exporting the audit log is itself logged.
-- ---------------------------------------------------------------------------

create function public.audit_note_export(row_count integer, filters jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.my_role() is null then raise exception 'Staff only.' using errcode = '42501'; end if;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), 'audit.exported', 'audit_log', null, jsonb_build_object('rows', row_count, 'filters', coalesce(filters, '{}'::jsonb)));
end;
$$;

-- ---------------------------------------------------------------------------
-- F15: students' data requests (a copy, a correction, deletion), tracked with a due date. Super admin only.
-- ---------------------------------------------------------------------------

create table public.data_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 254),
  kind text not null check (kind in ('copy', 'correct', 'delete')),
  received_on date not null,
  due_on date not null,
  status text not null default 'open' check (status in ('open', 'done', 'declined')),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz
);
alter table public.data_requests enable row level security;
revoke all on public.data_requests from anon, authenticated;

create function public.data_requests_list()
returns setof public.data_requests
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then raise exception 'Only the super admin handles data requests.' using errcode = '42501'; end if;
  return query select * from public.data_requests r order by (r.status = 'open') desc, r.due_on, r.created_at desc limit 200;
end;
$$;

/* Adds (id null) or updates a request. Due 30 days after it was received unless given. */
create function public.data_request_save(request uuid, req_email text, req_kind text, received date, due date, req_status text, req_notes text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare out uuid := request;
begin
  if not private.is_super_admin() then raise exception 'Only the super admin handles data requests.' using errcode = '42501'; end if;
  if req_kind not in ('copy', 'correct', 'delete') then raise exception 'Choose what they asked for.' using errcode = 'P0001'; end if;
  if req_status not in ('open', 'done', 'declined') then raise exception 'Unknown status.' using errcode = '22023'; end if;
  if lower(btrim(coalesce(req_email, ''))) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the email address the request came from.' using errcode = 'P0001'; end if;
  if received is null or received > (now() at time zone 'Asia/Dhaka')::date then raise exception 'The date it was received can''t be in the future.' using errcode = 'P0001'; end if;
  if req_status = 'declined' and char_length(btrim(coalesce(req_notes, ''))) < 3 then raise exception 'Note why it was declined.' using errcode = 'P0001'; end if;
  if request is null then
    insert into public.data_requests (email, kind, received_on, due_on, status, notes, created_by, done_at)
    values (lower(btrim(req_email)), req_kind, received, coalesce(due, received + 30), req_status, btrim(coalesce(req_notes, '')), (select auth.uid()),
            case when req_status <> 'open' then now() end)
    returning id into out;
  else
    update public.data_requests set email = lower(btrim(req_email)), kind = req_kind, received_on = received, due_on = coalesce(due, received + 30),
           status = req_status, notes = btrim(coalesce(req_notes, '')), updated_at = now(),
           done_at = case when req_status = 'open' then null else coalesce(done_at, now()) end
     where id = request;
    if not found then raise exception 'No such request.' using errcode = 'P0001'; end if;
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, details)
  values ((select auth.uid()), case when request is null then 'data_request.added' else 'data_request.' || req_status end, 'data_request', out::text,
          jsonb_build_object('kind', req_kind, 'email', lower(btrim(req_email))));
  return out;
end;
$$;

-- Open data requests count on the Overview, for the super admin.
create or replace function public.staff_overview()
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
      'setup_unfinished', (select count(*) from public.profiles p where not p.setup_complete),
      'removals_scheduled', (select count(*) from public.account_removals r where r.status = 'scheduled'));
  end if;
  if private.is_super_admin() then
    out := out || jsonb_build_object(
      'removal_requests', (select count(*) from public.account_removals r where r.status = 'requested' and r.requested_at >= now() - interval '14 days'),
      'data_requests_open', (select count(*) from public.data_requests d where d.status = 'open'),
      'data_requests_due', (select count(*) from public.data_requests d where d.status = 'open' and d.due_on <= (now() at time zone 'Asia/Dhaka')::date + 7));
  end if;
  return out;
end;
$$;

revoke execute on function public.site_set(text, jsonb), public.signup_block(text, boolean, text), public.signup_lists(), public.people_sign_out(uuid, text),
  public.people_password_reset(uuid), public.people_release_username(uuid, text, boolean), public.username_reserve(text, boolean, text),
  public.reserved_usernames_list(), public.staff_reset_two_step(uuid, text), public.staff_usage(), public.audit_note_export(integer, jsonb),
  public.data_requests_list(), public.data_request_save(uuid, text, text, date, date, text, text) from public, anon;
grant execute on function public.site_set(text, jsonb), public.signup_block(text, boolean, text), public.signup_lists(), public.people_sign_out(uuid, text),
  public.people_password_reset(uuid), public.people_release_username(uuid, text, boolean), public.username_reserve(text, boolean, text),
  public.reserved_usernames_list(), public.staff_reset_two_step(uuid, text), public.staff_usage(), public.audit_note_export(integer, jsonb),
  public.data_requests_list(), public.data_request_save(uuid, text, text, date, date, text, text) to authenticated;
