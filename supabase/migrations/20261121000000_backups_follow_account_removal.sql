-- The rollback copies kept when encryption came and went hold every student's records and keys. Removing an account
-- deleted its live rows (ON DELETE CASCADE) but left these copies behind. Tie each copy to its account the same way, so
-- removing an account (by an admin, the 30-day schedule, or the student) clears them too.
-- First drop rows of accounts already removed: the foreign key can't be added while they're there.
do $$
declare
  t text;
begin
  foreach t in array array[
    'records_before_encryption',
    'records_before_decrypt_20261109',
    'data_keys_before_decrypt_20261109',
    'key_escrow_before_decrypt_20261109'
  ] loop
    if to_regclass('private.' || t) is not null then
      execute format('delete from private.%I b where not exists (select 1 from auth.users u where u.id = b.user_id)', t);
      execute format(
        'alter table private.%I add constraint %I foreign key (user_id) references auth.users (id) on delete cascade',
        t,
        t || '_user_fk'
      );
    end if;
  end loop;
end
$$;
