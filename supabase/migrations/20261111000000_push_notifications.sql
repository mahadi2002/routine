-- Phone notifications (update 7, push). The server can't read a student's data (it's encrypted), so it can't decide
-- what to send. Instead each device works out its own reminders for the next days, encrypts each one for itself
-- (Web Push message encryption, RFC 8291: only that device's browser can open it) and uploads them with their send
-- times. The push-send function delivers what's due; the server stores and forwards ciphertext and never sees the text.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The browser's push service address. Only the known push services, so the server never posts anywhere else.
  endpoint text not null unique check (
    char_length(endpoint) <= 1000
    and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
  ),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  failures integer not null default 0
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

create policy "push subscriptions: your own" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy "push subscriptions: add your own" on public.push_subscriptions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "push subscriptions: remove your own" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

/* At most 5 devices per account; staff accounts get none (they don't use the planner). */
create function private.push_subscription_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.staff s where s.user_id = new.user_id) then
    raise exception 'Staff accounts don''t get planner notifications.' using errcode = '42501';
  end if;
  if (select count(*) from public.push_subscriptions p where p.user_id = new.user_id) >= 5 then
    raise exception 'Notifications are on for 5 devices already. Turn them off on one first.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger push_subscription_limit before insert on public.push_subscriptions for each row execute function private.push_subscription_limit();

create table public.push_messages (
  id bigint generated always as identity primary key,
  subscription_id uuid not null references public.push_subscriptions (id) on delete cascade,
  user_id uuid not null,
  send_at timestamptz not null,
  -- The encrypted message (aes128gcm, base64url): only the subscribed browser can read it.
  body text not null check (char_length(body) between 100 and 5500 and body ~ '^[A-Za-z0-9_-]+$'),
  -- How long the push service may hold it if the phone is offline, in seconds.
  ttl integer not null default 3600 check (ttl between 0 and 86400),
  urgency text not null default 'normal' check (urgency in ('low', 'normal', 'high')),
  sent_at timestamptz
);
create index push_messages_due_idx on public.push_messages (send_at) where sent_at is null;
create index push_messages_subscription_idx on public.push_messages (subscription_id);
alter table public.push_messages enable row level security;
revoke all on public.push_messages from anon, authenticated;
grant select, delete on public.push_messages to authenticated;
grant select, update, delete on public.push_messages to service_role;
create policy "push messages: your own" on public.push_messages for select to authenticated using (user_id = (select auth.uid()));
create policy "push messages: cancel your own" on public.push_messages for delete to authenticated using (user_id = (select auth.uid()));

/*
  Replaces a device's upcoming messages with a new set: [{"send_at": "...", "body": "<base64url>", "ttl": 3600,
  "urgency": "normal"}, …]. At most 200, from 5 minutes ago to 8 days ahead. Returns how many were scheduled.
*/
create function public.push_schedule(subscription uuid, items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  n integer;
begin
  if not exists (select 1 from public.push_subscriptions p where p.id = subscription and p.user_id = me) then
    raise exception 'Turn notifications on again on this device.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 200 then
    raise exception 'Up to 200 notifications can be scheduled at a time.' using errcode = 'P0001';
  end if;
  if not private.hit('push-schedule:' || me::text, 120, interval '1 hour') then
    raise exception 'Too many updates to notifications. Try again later.' using errcode = 'P0001';
  end if;
  delete from public.push_messages m where m.subscription_id = subscription and m.sent_at is null;
  insert into public.push_messages (subscription_id, user_id, send_at, body, ttl, urgency)
  select subscription, me, (i ->> 'send_at')::timestamptz, i ->> 'body', coalesce((i ->> 'ttl')::integer, 3600), coalesce(i ->> 'urgency', 'normal')
    from jsonb_array_elements(items) i
   where (i ->> 'send_at')::timestamptz between now() - interval '5 minutes' and now() + interval '8 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.push_schedule(uuid, jsonb) from public, anon;
grant execute on function public.push_schedule(uuid, jsonb) to authenticated;

/*
  For the push-send function (service role): claims up to `max` due messages so two runs never send one twice, drops
  ones whose time to live has passed, and clears sent ones after two days.
*/
create function public.push_claim(max integer default 200)
returns table (id bigint, subscription_id uuid, endpoint text, body text, ttl integer, urgency text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_messages m where m.sent_at is null and m.send_at + make_interval(secs => m.ttl) < now();
  delete from public.push_messages m where m.sent_at < now() - interval '2 days';
  return query
    with due as (
      select m.id from public.push_messages m
       where m.sent_at is null and m.send_at <= now()
       order by m.send_at
       limit greatest(1, least(max, 1000))
       for update skip locked
    )
    update public.push_messages m set sent_at = now()
      from due, public.push_subscriptions s
     where m.id = due.id and s.id = m.subscription_id
    returning m.id, m.subscription_id, s.endpoint, m.body, m.ttl, m.urgency;
end;
$$;

/* Records a delivery: a gone subscription (404/410) is removed; 10 failures in a row remove it too. */
create function public.push_result(subscription uuid, ok boolean, gone boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if gone then
    delete from public.push_subscriptions where id = subscription;
  elsif ok then
    update public.push_subscriptions set last_sent_at = now(), failures = 0 where id = subscription;
  else
    update public.push_subscriptions set failures = failures + 1 where id = subscription;
    delete from public.push_subscriptions where id = subscription and failures >= 10;
  end if;
end;
$$;
revoke execute on function public.push_claim(integer), public.push_result(uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.push_claim(integer), public.push_result(uuid, boolean, boolean) to service_role;
