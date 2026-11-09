-- Owner decision, 9 Nov 2026: student data is no longer encrypted. It lives on the server, tied to the account, and is
-- restored at sign-in. Existing sealed rows are turned back into plain rows by each student's own app (only it can open
-- them); finish_decrypt then removes that account's keys. Database rules still limit each row to its owner.

-- A copy of what exists today, in case the conversion has to be undone. Readable only by the database owner.
create table private.records_before_decrypt_20261109 as select * from public.records;
create table private.data_keys_before_decrypt_20261109 as select * from public.data_keys;
create table private.key_escrow_before_decrypt_20261109 as select * from public.key_escrow;

-- Any body may be stored now; sealed rows stay until their owner's app converts them.
create or replace function private.body_allowed(body jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select true
$$;

/* Once none of the caller's records are sealed, removes their keys. Returns whether it did. */
create function private.finish_decrypt()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if exists (select 1 from public.records r where r.user_id = uid and r.data ->> 'e' = '1' and r.data ? 'ct') then
    return false;
  end if;
  delete from public.key_escrow k where k.user_id = uid;
  delete from public.data_keys k where k.user_id = uid;
  return true;
end;
$$;
revoke execute on function private.finish_decrypt() from public, anon;
grant execute on function private.finish_decrypt() to authenticated;

create function public.finish_decrypt()
returns boolean
language sql
set search_path = ''
as $$ select private.finish_decrypt() $$;
revoke execute on function public.finish_decrypt() from public, anon;
grant execute on function public.finish_decrypt() to authenticated;
