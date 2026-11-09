-- Supabase Auth cannot read banned_until = 'infinity', so it could not delete or look up a suspended account.
-- Use a far-future date instead, in both functions that set it and on accounts already banned.
do $$
declare f regprocedure;
begin
  foreach f in array array['private.lock_account'::regproc::oid::regprocedure, 'public.people_suspend'::regproc::oid::regprocedure] loop
    execute replace(pg_get_functiondef(f), $s$'infinity'::timestamptz$s$, $s$'2999-12-31 00:00:00+00'::timestamptz$s$);
  end loop;
end $$;

update auth.users set banned_until = '2999-12-31 00:00:00+00' where banned_until = 'infinity';
