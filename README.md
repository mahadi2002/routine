# রুটিন (Routine)

Unofficial trimester planner for university students, starting with UIU Fall 2026 (263). Not affiliated with any university.
The spec is [`PLAN.md`](PLAN.md); build rules are in [`CLAUDE.md`](CLAUDE.md).

```bash
npm install
npm run dev        # local dev server
npm run test       # Vitest: engine, data layer, exports
npm run build      # typecheck + production build (PWA)
npm run e2e        # Playwright: smoke, downloads, offline, responsive (320–2560px)
```

## Layout
- `src/engine/` – pure schedule engine (RRULE, official rules, edit scopes, conflicts, attendance, colours). No DOM/React.
- `src/db/` – Dexie (IndexedDB) store, seeding, JSON backup. No React.
- `src/export/` – `.ics` and CSV (pure) plus canvas renderers for the PDF routine and PNG wallpaper.
- `src/ui/` – React views.
- `data/calendars/uiu-263.json` – hand-entered Fall 2026 calendar (rules, not dates).
- `e2e/` – Playwright tests; responsive screenshots go to `e2e-screenshots/`.

## Accounts and sync (Phase 2)

Without Supabase settings the app runs local-only (Phase 1 behaviour). To turn accounts on:

1. **Link a project and apply the schema**
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   npx supabase functions deploy delete-account
   ```
2. **Configure the web app**: copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Dashboard → Settings → API Keys). Set the same two variables in Cloudflare Pages.
3. **Auth URLs**: Dashboard → Authentication → URL Configuration. Set the Site URL to your deployed origin and add `http://localhost:5173` for development.
4. **Google sign-in (optional)**: create an OAuth client ("Web application") in Google Cloud Console with the redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, then paste the client ID and secret into Dashboard → Authentication → Sign In / Providers → Google. Magic-link email works without this.
5. **Reps** (can mark section templates verified): set `app_metadata.role` to `editor` (or `admin` for the owner). Run this in the SQL editor:
   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"editor"}' where email = 'rep@example.com';
   ```
   The user must sign out and in again to get the new role. Never use `user_metadata` for roles: users can edit it.

How sync works: `src/sync/sync.ts`. Each record syncs on its own, and the newest edit wins. Deletions sync as tombstones. Sync runs on sign-in, on reconnect, when the tab regains focus, every minute, and two seconds after a local edit. RLS and sync are tested against the real migration in an in-process Postgres (`supabase/tests/`), so `npm run test` needs no Docker.
