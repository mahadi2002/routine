-- A tab still running the pre-removal app re-sealed plain rows after that account's keys were gone (9 Nov 2026).
-- Nothing may write a sealed body any more; existing sealed rows can still be replaced by plain ones or removed.
create or replace function private.body_allowed(body jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select body is null or not coalesce(body ->> 'e' = '1' and body ? 'ct', false)
$$;
