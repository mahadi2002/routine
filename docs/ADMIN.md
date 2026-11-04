# Staff console: accounts and removals

Owner decisions of 4 Nov 2026 (AUDIT-PLAN §7.5). Migration `20261114000000_people_admin.sql`, function `account-removals`.

## Who can do what

| Action | Super admin | Admin with Student accounts | Other admins, reps |
|---|---|---|---|
| See the user list and an account's details (account information only; the routine is encrypted) | Yes | Yes | No |
| Suspend or restore an account | Yes | Yes | No |
| Remove an account | Yes: after 30 days, or permanently now | Ask the super admin | No |
| Decide a removal request (lapses after 14 days) | Yes | No | No |
| Cancel a scheduled removal, withdraw a request | Yes | Yes | No |
| Appoint, change, remove reps (any area) | Yes | Yes (every admin) | No |
| Appoint, change, remove admins | Yes | No | No |
| Sign an account out everywhere; send a password reset email; release a username | Yes | Yes (student accounts) | No |
| Reserve usernames; reset a staff member's two-step sign-in | Yes | No | No |
| Site notice, maintenance mode, feature switches, pause sign-ups, allow/block addresses (Site tab) | Yes | No | No |
| Usage counts (Overview) | Yes | Yes (all admins) | No |
| Audit log filters and CSV export (the export is logged) | Yes | Yes | Yes (what they may see) |
| Data requests (copy, correction, deletion), due in 30 days (People › Data requests) | Yes | No | No |

Opening an account's details, and every action, is written to the audit log. Staff accounts are never removed
here: take them off the team first.

## How a removal happens

1. The account is signed out everywhere and can't sign in (it's "banned" in Supabase Auth) as soon as a removal is
   scheduled, approved or done "now".
2. On the date (now, or 30 days later) the `account-removals` function deletes the profile photo and feedback
   screenshots, then the user. Synced records, data keys, reports and push devices go with it (ON DELETE CASCADE).
3. "Remove permanently now" calls the function straight away with the super admin's own sign-in. Everything else
   (and anything "now" couldn't finish) is picked up by the daily schedule below.

## Setup (once, after a backup)

1. Apply the migration (it only adds; rollback in `routine-backups/rollback-20261114.sql`).
2. Deploy the function `account-removals` with `verify_jwt = false` (it checks the caller itself: the schedule's
   secret, or the super admin with two-step sign-in). Also redeploy `delete-account` (now also removes feedback
   screenshots). Both use `supabase/functions/_shared/removeUser.ts`.
3. Schedule it daily. It reuses the push schedule's secret (`push_cron_secret` in Vault, `PUSH_CRON_SECRET` in the
   function secrets) unless `REMOVALS_CRON_SECRET` is set:

```sql
select cron.schedule(
  'account-removals',
  '30 21 * * *', -- 03:30 in Dhaka
  $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/account-removals',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb
  );
  $$
);
```

To pause removals: `select cron.unschedule('account-removals');` (scheduled accounts stay signed out).

## Site settings (releases 2 and 3, migration `20261115000000_admin_releases_2_3.sql`)

- **Notice:** shown at the top of every page (signed out, students, staff) within 10 minutes.
- **Maintenance mode:** students keep using the app; nothing syncs. Their changes wait on the device and sync when
  it's turned off. Turn it on before changing the database by hand, and off afterwards.
- **Feature switches:** phone notifications, report screenshots, offered sections. Off hides the feature; nothing is
  deleted.
- **Sign-ups:** pausing stops new accounts; allowed addresses can still sign up (and without a UIU address, for staff);
  blocked addresses never can. The UIU domain rule itself changes when CITS confirms the student domains.
- **Password reset:** staff never see or set passwords. After a reset, the student needs their recovery code (or old
  password) to open their encrypted data; the confirm step says so.

