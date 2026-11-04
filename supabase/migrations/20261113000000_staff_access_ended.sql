-- A staff member whose end date has passed is no longer staff (my_staff() returns nothing), and the app used to treat
-- the account as a student's: it made a data key and asked for setup. This tells the app the caller's staff access
-- ended, and when, so it can say so instead. Nothing else changes: every staff check still ignores expired staff.

create function private.my_staff_ended()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select s.expires_at
    from public.staff s
   where s.user_id = (select auth.uid()) and s.expires_at is not null and s.expires_at <= now()
$$;
revoke execute on function private.my_staff_ended() from public, anon;
grant execute on function private.my_staff_ended() to authenticated;

create function public.my_staff_ended()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select private.my_staff_ended()
$$;
revoke execute on function public.my_staff_ended() from public, anon;
grant execute on function public.my_staff_ended() to authenticated;
