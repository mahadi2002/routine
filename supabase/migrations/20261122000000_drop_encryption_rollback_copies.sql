-- No account holds encrypted data any more (the last three were removed on 10 Nov 2026, at the owner's request), so
-- the rollback copies kept around the encryption change are no longer needed. Dropping them deletes the last copies of
-- that old data.
drop table if exists private.records_before_encryption;
drop table if exists private.records_before_decrypt_20261109;
drop table if exists private.data_keys_before_decrypt_20261109;
drop table if exists private.key_escrow_before_decrypt_20261109;
