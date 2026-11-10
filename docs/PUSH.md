# Phone notifications (push)

Students turn notifications on per device in **Settings › Reminders › Phone notifications**. Reminders follow the
same choices as the calendar link (classes, CTs and hand-ins, tasks, deadlines).

## How it works, and why the server can't read them

The server never works out what to send: each device plans its own reminders and encrypts them for itself, so the
push service and our server only ever carry ciphertext. (This was first built when student data was end-to-end
encrypted; it stayed this way after that ended in Nov 2026, because it keeps reminder text off the server.)

1. The device subscribes with its browser's push service (Google, Apple, Mozilla or Microsoft) and registers only the
   push address (`push_subscriptions`). The subscription's keys stay on the device.
2. While the app is open, the device works out the next 7 days of reminders (`src/engine/pushPlan.ts`), encrypts each
   one for itself (Web Push message encryption, RFC 8291, `src/sync/pushCrypto.ts`) and replaces its scheduled
   messages (`push_schedule()`). It refreshes after changes and at least every 12 hours.
3. Every minute the database schedule calls the `push-send` function, which claims what's due (`push_claim()`), signs
   each request with the VAPID key (RFC 8292) and forwards the ciphertext. Gone devices (404/410) and devices that
   fail 10 times in a row are removed (`push_result()`).

If a student doesn't open রুটিন for a week, their scheduled reminders run out until the next visit.
On iPhone and iPad, notifications work only from the Home Screen app (iOS 16.4 or later): Apple's rule.

## One-time setup (owner)

1. **Keys.** Run `node scripts/vapid-keys.mjs`. Keep the private key out of the repository.
2. **GitHub** (repository variables): `VITE_VAPID_PUBLIC_KEY` = the public key. Without it the app hides the setting.
3. **Supabase secrets** (Edge Functions › Secrets): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_SUBJECT` (e.g. `mailto:you@example.com`), and `PUSH_CRON_SECRET` (a long random string).
4. **Migration** `20261111000000_push_notifications.sql` (after a backup, like the others).
5. **Function:** deploy `push-send` (`verify_jwt = false`, see `supabase/config.toml`).
6. **Schedule:** enable the `pg_cron` and `pg_net` extensions, store the secret in Vault, then schedule the call:

```sql
select vault.create_secret('<PUSH_CRON_SECRET>', 'push_cron_secret');
select cron.schedule(
  'push-send',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/push-send',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb
  );
  $$
);
```

To pause delivery: `select cron.unschedule('push-send');`. To remove everything: drop the two tables and the three
functions from the migration (students' devices simply stop getting messages).
