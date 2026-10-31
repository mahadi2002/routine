-- The staff team functions move to the unexposed `private` schema; the API keeps the same names
-- through SECURITY INVOKER wrappers in `public` (the pattern the older role functions used).
-- Behaviour and grants are unchanged: each private function still checks the caller first.
-- This clears the advisor warning "Signed-In Users Can Execute SECURITY DEFINER Function".

alter function public.my_staff() set schema private;
alter function public.staff_list() set schema private;
alter function public.staff_set(text, text, jsonb, timestamptz) set schema private;
alter function public.staff_remove(uuid) set schema private;

create function public.my_staff()
returns table (role text, scopes jsonb, mfa_ok boolean, expires_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.my_staff()
$$;

create function public.staff_list()
returns table (user_id uuid, email text, role text, scopes jsonb, expires_at timestamptz, created_at timestamptz, is_you boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.staff_list()
$$;

create function public.staff_set(target_email text, new_role text, new_scopes jsonb, new_expires_at timestamptz default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.staff_set(target_email, new_role, new_scopes, new_expires_at)
$$;

create function public.staff_remove(target uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.staff_remove(target)
$$;

revoke execute on function public.my_staff(), public.staff_list(), public.staff_set(text, text, jsonb, timestamptz), public.staff_remove(uuid) from public, anon;
grant execute on function public.my_staff(), public.staff_list(), public.staff_set(text, text, jsonb, timestamptz), public.staff_remove(uuid) to authenticated;
