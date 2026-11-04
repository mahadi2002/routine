-- Admin features, release 1 (owner decisions 4 Nov 2026, AUDIT-PLAN §7.5):
--   F1/F2  the user list and a person's account details (account information only, never the encrypted routine);
--          opening a person's details is written to the audit log.
--   F3     the super admin removes an account: a 30-day grace period with restore, or "remove permanently now".
--   F4     an admin asks for a removal; the super admin approves or declines it (requests lapse after 14 days).
--   F5     admins appoint, change and remove reps in any area. Only the super admin appoints admins.
-- Accounts are deleted by the account-removals function (service role), never by these functions directly.

-- ---------------------------------------------------------------------------
-- F5: admins manage reps in any area (they used to be limited to their own areas).
-- ---------------------------------------------------------------------------

create or replace function private.manages(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_super_admin() then coalesce(private.staff_role_of(target), '') <> 'super_admin'
    when private.my_role() = 'admin' then exists (select 1 from public.staff s where s.user_id = target and s.role = 'rep')
    else false
  end
$$;
revoke execute on function private.manages(uuid) from public, anon, authenticated;

create or replace function private.staff_set(target_email text, new_role text, new_scopes jsonb, new_expires_at timestamptz default null)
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
begin
  if private.role_rank(my) < 2 then
    raise exception 'only admins can appoint staff' using errcode = '42501';
  end if;
  if new_role not in ('admin', 'rep') then
    raise exception 'the role must be admin or rep' using errcode = '22023';
  end if;
  if my = 'admin' and new_role <> 'rep' then
    raise exception 'only the super admin can appoint admins' using errcode = '42501';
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
    raise exception 'only the super admin can change an admin' using errcode = '42501';
  end if;
  if not private.has_verified_factor(target) then
    raise exception 'they need to turn on two-step sign-in first (Settings → Two-step sign-in)' using errcode = '42501';
  end if;
  -- A student account that is being removed can't be made staff.
  if exists (select 1 from public.account_removals r where r.user_id = target and r.status in ('requested', 'scheduled')) then
    raise exception 'that account is being removed' using errcode = '42501';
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
revoke execute on function private.staff_set(text, text, jsonb, timestamptz) from public, anon;
grant execute on function private.staff_set(text, text, jsonb, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Removals: one row per request or scheduled removal. Read and written only through the functions below (and the
-- account-removals function with the service role). The row outlives the account, so the history stays.
-- ---------------------------------------------------------------------------

create table public.account_removals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text not null,
  status text not null check (status in ('requested', 'declined', 'expired', 'scheduled', 'restored', 'done')),
  reason text not null check (char_length(reason) between 3 and 500),
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  -- When the account goes for good (scheduled removals). Now for "remove permanently now".
  remove_after timestamptz,
  done_at timestamptz
);
alter table public.account_removals enable row level security;
revoke all on public.account_removals from anon, authenticated;
create unique index account_removals_open on public.account_removals (user_id) where status in ('requested', 'scheduled');
create index account_removals_due on public.account_removals (remove_after) where status = 'scheduled';

/* People admins (and the super admin) may see accounts. */
create function private.sees_people()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can('area', 'people', 'admin')
$$;
revoke execute on function private.sees_people() from public, anon, authenticated;

/* A student account that may be acted on: it exists and isn't staff. Returns its email. */
create function private.student_email(target uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare e text;
begin
  select u.email::text into e from auth.users u where u.id = target;
  if e is null then raise exception 'No such account.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.staff s where s.user_id = target) then
    raise exception 'That is a staff account: change it on the Team page.' using errcode = '42501';
  end if;
  return e;
end;
$$;
revoke execute on function private.student_email(uuid) from public, anon, authenticated;

/* Signs an account out everywhere and keeps it out (removal pending), or lets it back in. */
create function private.lock_account(target uuid, locked boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update auth.users set banned_until = case when locked then 'infinity'::timestamptz else null end where id = target;
  delete from auth.refresh_tokens where locked and user_id = target::text;
  delete from auth.sessions where locked and user_id = target;
$$;
revoke execute on function private.lock_account(uuid, boolean) from public, anon, authenticated;

/* Requests older than 14 days lapse. Run before anything reads or decides requests. */
create function private.expire_removal_requests()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.account_removals set status = 'expired', decided_at = now()
   where status = 'requested' and requested_at < now() - interval '14 days';
$$;
revoke execute on function private.expire_removal_requests() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- F1: the user list. Filters and paging; account information only.
-- ---------------------------------------------------------------------------

create function public.people_list(q text default null, programme text default null, state text default 'all', page_size integer default 50, page_offset integer default 0)
returns table (user_id uuid, email text, username text, programme_id text, intake text, setup_complete boolean, created_at timestamptz,
               last_sign_in_at timestamptz, suspended boolean, staff_role text, removal text, remove_after timestamptz, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.sees_people() then
    raise exception 'Only a people admin can see accounts.' using errcode = '42501';
  end if;
  if state not in ('all', 'active', 'suspended', 'setup_unfinished', 'removal', 'staff') then
    raise exception 'Unknown filter.' using errcode = '22023';
  end if;
  page_size := least(greatest(coalesce(page_size, 50), 1), 200);
  return query
    with rows as (
      select u.id, u.email::text as email, p.username, p.programme_id, p.intake, coalesce(p.setup_complete, false) as setup_complete,
             u.created_at, u.last_sign_in_at, coalesce(u.banned_until > now(), false) as suspended, s.role as staff_role,
             r.status as removal, r.remove_after
        from auth.users u
        left join public.profiles p on p.user_id = u.id
        left join public.staff s on s.user_id = u.id
        left join public.account_removals r on r.user_id = u.id and r.status in ('requested', 'scheduled')
       where (coalesce(btrim(q), '') = '' or u.email ilike '%' || btrim(q) || '%' or p.username ilike '%' || lower(btrim(q)) || '%')
         and (programme is null or p.programme_id = programme)
         and case state
               when 'active' then not coalesce(u.banned_until > now(), false) and s.role is null
               when 'suspended' then coalesce(u.banned_until > now(), false)
               when 'setup_unfinished' then not coalesce(p.setup_complete, false) and s.role is null
               when 'removal' then r.status is not null
               when 'staff' then s.role is not null
               else true
             end
    )
    select rows.*, count(*) over () from rows
     order by rows.created_at desc
     limit page_size offset greatest(coalesce(page_offset, 0), 0);
end;
$$;

-- ---------------------------------------------------------------------------
-- F2: one person's account details. Logged as viewed.
-- ---------------------------------------------------------------------------

create function public.people_detail(target uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare out jsonb;
begin
  if not private.sees_people() then
    raise exception 'Only a people admin can see accounts.' using errcode = '42501';
  end if;
  perform private.expire_removal_requests();
  select jsonb_build_object(
           'user_id', u.id, 'email', u.email, 'username', p.username, 'programme_id', p.programme_id, 'intake', p.intake,
           'setup_complete', coalesce(p.setup_complete, false), 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
           'suspended', coalesce(u.banned_until > now(), false), 'staff_role', s.role,
           'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
           'push_devices', (select count(*) from public.push_subscriptions x where x.user_id = u.id),
           'records', (select count(*) from public.records x where x.user_id = u.id),
           'reports', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'type', f.type, 'status', f.status, 'created_at', f.created_at) order by f.created_at desc)
                                  from public.feedback_reports f where f.user_id = u.id), '[]'::jsonb),
           'removal', (select jsonb_build_object('id', r.id, 'status', r.status, 'reason', r.reason, 'requested_at', r.requested_at,
                                                 'requested_by', (select x.email from auth.users x where x.id = r.requested_by), 'remove_after', r.remove_after)
                         from public.account_removals r where r.user_id = u.id and r.status in ('requested', 'scheduled')),
           'history', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'action', a.action, 'actor', (select x.email from auth.users x where x.id = a.actor), 'details', a.details) order by a.at desc)
                                  from (select * from public.audit_log a where a.entity = 'user' and a.entity_id = u.id::text order by a.at desc limit 50) a), '[]'::jsonb)
         )
    into out
    from auth.users u
    left join public.profiles p on p.user_id = u.id
    left join public.staff s on s.user_id = u.id
   where u.id = target;
  if out is null then raise exception 'No such account.' using errcode = 'P0001'; end if;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), 'person.viewed', 'user', target::text, '{}'::jsonb, 'area', 'people');
  return out;
end;
$$;

-- ---------------------------------------------------------------------------
-- F4: an admin asks for a removal; F3: the super admin removes (or decides a request); restore.
-- ---------------------------------------------------------------------------

create function public.people_request_removal(target uuid, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare e text;
begin
  if not private.sees_people() or private.is_super_admin() then
    raise exception 'Only a people admin asks for a removal (the super admin removes directly).' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then
    raise exception 'Give a reason (the super admin sees it, and it goes in the audit log).' using errcode = 'P0001';
  end if;
  e := private.student_email(target);
  perform private.expire_removal_requests();
  if exists (select 1 from public.account_removals r where r.user_id = target and r.status in ('requested', 'scheduled')) then
    raise exception 'A removal is already asked for or scheduled for this account.' using errcode = 'P0001';
  end if;
  insert into public.account_removals (user_id, email, status, reason, requested_by)
  values (target, e, 'requested', btrim(why), (select auth.uid()));
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), 'person.removal_requested', 'user', target::text, jsonb_build_object('reason', btrim(why)), 'area', 'people');
end;
$$;

create function public.people_remove(target uuid, why text, permanent boolean default false)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare e text; at timestamptz := case when permanent then now() else now() + interval '30 days' end;
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin removes accounts. Admins ask for a removal instead.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then
    raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001';
  end if;
  e := private.student_email(target);
  perform private.expire_removal_requests();
  -- A pending request from an admin is approved by this removal.
  update public.account_removals set status = 'scheduled', decided_by = (select auth.uid()), decided_at = now(), decision_note = btrim(why), remove_after = at
   where user_id = target and status = 'requested';
  if not found then
    if exists (select 1 from public.account_removals r where r.user_id = target and r.status = 'scheduled') then
      -- Already scheduled: "permanently now" brings the date forward.
      update public.account_removals set remove_after = least(remove_after, at) where user_id = target and status = 'scheduled';
    else
      insert into public.account_removals (user_id, email, status, reason, requested_by, decided_by, decided_at, remove_after)
      values (target, e, 'scheduled', btrim(why), (select auth.uid()), (select auth.uid()), now(), at);
    end if;
  end if;
  perform private.lock_account(target, true);
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), case when permanent then 'person.removal_now' else 'person.removal_scheduled' end, 'user', target::text,
          jsonb_build_object('reason', btrim(why), 'remove_after', at), 'area', 'people');
  return at;
end;
$$;

create function public.people_decide_removal(request uuid, approve boolean, note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r public.account_removals;
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin decides removal requests.' using errcode = '42501';
  end if;
  perform private.expire_removal_requests();
  select * into r from public.account_removals x where x.id = request;
  if r.id is null then raise exception 'No such request.' using errcode = 'P0001'; end if;
  if r.status = 'expired' then raise exception 'This request lapsed after 14 days. The admin can ask again.' using errcode = 'P0001'; end if;
  if r.status <> 'requested' then raise exception 'This request was already decided.' using errcode = 'P0001'; end if;
  if not approve and char_length(btrim(coalesce(note, ''))) < 3 then
    raise exception 'Say why you decline it (the admin sees this).' using errcode = 'P0001';
  end if;
  if approve then
    perform private.student_email(r.user_id);
    update public.account_removals set status = 'scheduled', decided_by = (select auth.uid()), decided_at = now(),
           decision_note = nullif(btrim(coalesce(note, '')), ''), remove_after = now() + interval '30 days'
     where id = request;
    perform private.lock_account(r.user_id, true);
  else
    update public.account_removals set status = 'declined', decided_by = (select auth.uid()), decided_at = now(), decision_note = btrim(note)
     where id = request;
  end if;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), case when approve then 'person.removal_approved' else 'person.removal_declined' end, 'user', r.user_id::text,
          jsonb_build_object('note', nullif(btrim(coalesce(note, '')), ''), 'requested_by', (select x.email from auth.users x where x.id = r.requested_by)), 'area', 'people');
end;
$$;

/* Stops a scheduled removal (or withdraws a request) and lets the account sign in again. */
create function public.people_cancel_removal(target uuid, why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare was text;
begin
  if not private.sees_people() then
    raise exception 'Only a people admin can do this.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(why, ''))) < 3 then
    raise exception 'Give a reason (it goes in the audit log).' using errcode = 'P0001';
  end if;
  select r.status into was from public.account_removals r where r.user_id = target and r.status in ('requested', 'scheduled');
  if was is null then raise exception 'Nothing to cancel: no removal is pending for this account.' using errcode = 'P0001'; end if;
  -- Admins may withdraw a request, and stop a scheduled removal (the safe direction); the super admin both.
  update public.account_removals set status = 'restored', decided_by = (select auth.uid()), decided_at = now(), decision_note = btrim(why)
   where user_id = target and status in ('requested', 'scheduled');
  if was = 'scheduled' then perform private.lock_account(target, false); end if;
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  values ((select auth.uid()), case when was = 'scheduled' then 'person.removal_cancelled' else 'person.removal_withdrawn' end, 'user', target::text,
          jsonb_build_object('reason', btrim(why)), 'area', 'people');
end;
$$;

/* Requests and scheduled removals: the super admin sees all; an admin sees what they asked for. Lapsed ones close first. */
create function public.people_removals()
returns table (id uuid, user_id uuid, email text, status text, reason text, requested_by text, requested_at timestamptz,
               decided_by text, decided_at timestamptz, decision_note text, remove_after timestamptz, done_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.sees_people() then
    raise exception 'Only a people admin can see removals.' using errcode = '42501';
  end if;
  perform private.expire_removal_requests();
  return query
    select r.id, r.user_id, r.email, r.status, r.reason, (select x.email::text from auth.users x where x.id = r.requested_by), r.requested_at,
           (select x.email::text from auth.users x where x.id = r.decided_by), r.decided_at, r.decision_note, r.remove_after, r.done_at
      from public.account_removals r
     where (private.is_super_admin() or r.requested_by = (select auth.uid()))
       and (r.status in ('requested', 'scheduled') or coalesce(r.decided_at, r.requested_at) > now() - interval '30 days')
     order by case r.status when 'requested' then 0 when 'scheduled' then 1 else 2 end, r.requested_at desc
     limit 200;
end;
$$;

/* The removal job (service role only): marks a removal done once the account is deleted. */
create function private.removal_done(removal uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.account_removals set status = 'done', done_at = now() where id = removal and status = 'scheduled';
  insert into public.audit_log (actor, action, entity, entity_id, details, scope_kind, scope)
  select null, 'person.removed', 'user', r.user_id::text, jsonb_build_object('email', r.email), 'area', 'people'
    from public.account_removals r where r.id = removal;
$$;
revoke execute on function private.removal_done(uuid) from public, anon, authenticated;
grant execute on function private.removal_done(uuid) to service_role;

/* Removals whose date has come (service role only), for the account-removals function. */
create function public.removals_due()
returns table (id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.user_id from public.account_removals r where r.status = 'scheduled' and r.remove_after <= now() order by r.remove_after limit 50
$$;
revoke execute on function public.removals_due() from public, anon, authenticated;
grant execute on function public.removals_due() to service_role;

create function public.removal_done(removal uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.removal_done(removal)
$$;
revoke execute on function public.removal_done(uuid) from public, anon, authenticated;
grant execute on function public.removal_done(uuid) to service_role;

-- The Overview counts removal requests waiting for the super admin.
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
    out := out || jsonb_build_object('removal_requests',
      (select count(*) from public.account_removals r where r.status = 'requested' and r.requested_at >= now() - interval '14 days'));
  end if;
  return out;
end;
$$;

revoke execute on function public.people_list(text, text, text, integer, integer), public.people_detail(uuid), public.people_request_removal(uuid, text),
  public.people_remove(uuid, text, boolean), public.people_decide_removal(uuid, boolean, text), public.people_cancel_removal(uuid, text),
  public.people_removals() from public, anon;
grant execute on function public.people_list(text, text, text, integer, integer), public.people_detail(uuid), public.people_request_removal(uuid, text),
  public.people_remove(uuid, text, boolean), public.people_decide_removal(uuid, boolean, text), public.people_cancel_removal(uuid, text),
  public.people_removals() to authenticated;
