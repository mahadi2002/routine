-- New accounts (and email changes) must use a student address: letters, then the 6 or 7 ID digits, at a programme
-- subdomain, e.g. arahman241001@bscse.uiu.ac.bd. Staff and faculty forms such as alif@uiu.ac.bd or
-- teacher@cse.uiu.ac.bd are refused unless the super admin puts the address on the sign-up allowlist.
-- Accounts made before this rule keep working: the guard only runs on a new account or a changed address.

create function private.is_student_email(e text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(coalesce(e, ''))) ~ '^[a-z.]+[0-9]{6,7}@[a-z0-9-]+\.uiu\.ac\.bd$'
$$;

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
    if not private.is_student_email(new.email) and not allowed then
      raise exception 'Use your UIU student email, like name241001@bscse.uiu.ac.bd.' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' and not allowed and coalesce((private.site('signups') ->> 'paused')::boolean, false) then
      raise exception 'New sign-ups are paused for now. Please try again later.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
