# রুটিন (Routine)


<img src="https://raw.githubusercontent.com/mahadi2002/mahadi2002/main/assets/diagrams/routine.svg" width="100%" alt="রুটিন: your schedule and deadlines → stored offline-first → synced across devices → today's view"/>

Unofficial trimester planner for university students, starting with UIU Fall 2026 (263). Not affiliated with any university.
The spec is [`PLAN.md`](PLAN.md); build rules are in [`CLAUDE.md`](CLAUDE.md).

```bash
npm install
npm run dev        # local dev server
npm run test       # Vitest: engine, data layer, exports
npm run build      # typecheck + production build (PWA) into .cloudflare/output
npm run e2e        # Playwright: smoke, downloads, offline, responsive (320–2560px)
```

## Layout
- `src/engine/` – pure schedule engine (RRULE, official rules, edit scopes, conflicts, attendance, colours). No DOM/React.
- `src/db/` – Dexie (IndexedDB) store, seeding, JSON backup. No React.
- `src/export/` – `.ics` and CSV (pure) plus canvas renderers for the PDF routine and PNG wallpaper.
- `src/ui/` – React views.
- `data/calendars/uiu-263.json` – hand-entered Fall 2026 calendar (rules, not dates).
- `e2e/` – Playwright tests; responsive screenshots go to `e2e-screenshots/`.

## Deploy (Cloudflare Workers static assets)

The site is a Worker that only serves static files: no server code. `cloudflare.config.ts` names it and turns on SPA routing (unknown paths get `index.html`). The build writes a `_headers` file (`build/headers.ts`) with:
- a Content-Security-Policy: only this site's own scripts (plus a hash for the inline theme script), and network access only to this site and the Supabase project in `VITE_SUPABASE_URL`. No `unsafe-inline`, no other hosts.
- `nosniff`, a strict referrer policy, a Permissions-Policy, `frame-ancestors 'none'`, COOP and HSTS.
- cache rules: hashed files under `/assets/` are cached for a year; the page, `sw.js` and the manifest are revalidated each time so updates reach people.

`npm run e2e` serves the build in workerd (`vite preview` with the Cloudflare plugin), so every e2e test runs under the real headers and fails on any CSP violation.

**Automatic deploys (recommended).** `.github/workflows/deploy.yml` publishes `main` after CI passes on it (or on demand: Actions → Deploy → Run workflow). Set these once in GitHub → Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → template "Edit Cloudflare Workers" |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → Workers & Pages (right sidebar) |
| Variable | `VITE_SUPABASE_URL` | your project URL |
| Variable | `VITE_SUPABASE_PUBLISHABLE_KEY` | your publishable key (public) |
| Variable (optional) | `VITE_AUTH_GOOGLE` | `1` once Google sign-in is configured in Supabase; shows "Continue with Google" |

Until the token is set, the workflow notes "Not deployed" and stops.

**By hand** (needs a Cloudflare account; the first run opens a browser to sign in):
```bash
npm run build
npx cf deploy --prebuilt
```
Then add your domain in the Cloudflare dashboard and set Supabase's Site URL (below) to it. If you change `VITE_SUPABASE_URL`, rebuild so the CSP follows.

## Accounts and sync (Phase 2)

Without Supabase settings the app runs local-only (Phase 1 behaviour). To turn accounts on:

1. **Link a project and apply the schema**
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   npx supabase functions deploy delete-account
   ```
2. **Configure the web app**: copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Dashboard → Settings → API Keys). They are read at build time, so set them wherever you run `npm run build` before deploying.
3. **Auth URLs**: Dashboard → Authentication → URL Configuration. Set the Site URL to your deployed origin and add `http://localhost:5173` for development.
4. **Google sign-in (optional)**: create an OAuth client ("Web application") in Google Cloud Console with the redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, then paste the client ID and secret into Dashboard → Authentication → Sign In / Providers → Google. Magic-link email works without this.
5. **Staff** (super admin, admins, reps): see "Staff roles" below. Roles live in the `staff` tables, never in `user_metadata` (users can edit it) or `app_metadata`.
6. **Two-step sign-in**: staff powers need it. In the dashboard, Authentication → Multi-Factor → enable **TOTP (authenticator app)** (free).

How sync works: `src/sync/sync.ts`. Each record syncs on its own, and the newest edit wins. Deletions sync as tombstones. Sync runs on sign-in, on reconnect, when the tab regains focus, every minute, and two seconds after a local edit. RLS and sync are tested against the real migration in an in-process Postgres (`supabase/tests/`), so `npm run test` needs no Docker.

## Official calendar admin (Phase 3)

### Staff roles

| Role | Who | Can |
|---|---|---|
| **Super admin** | The owner. Exactly one. | Everything, everywhere. Appoints and removes admins and reps, reads the whole audit log. Can't be changed or removed from the app. |
| **Admin** | Appointed by the super admin | Only in their **areas**: publish or reject calendar versions, verify section templates, appoint and remove reps with areas they have, read their areas' audit log. |
| **Rep** | Appointed by the super admin or an area admin | Only in their areas: draft and submit calendar changes, verify section templates. |

**Areas** are calendar series (Undergraduate, Graduate, Pharmacy) and course-code prefixes (CSE, PHY…) for section templates. Assignments can have an end date, such as the last day of the trimester.

- **Separate accounts:** a staff account opens only the staff console (no planner or profile, and it never syncs student data). Staff who are also students plan their own trimester with a second, student account.
- **Becoming the super admin:** the migration `20261031000000_staff_roles_v2.sql` makes the project's single existing admin the super admin. On a new project, sign in once and run in the SQL editor: `insert into public.staff (user_id, role) select id, 'super_admin' from auth.users where email = 'you@example.com';`. To hand it over later, see the comment at the top of that migration.
- **Appointing staff:** **Team** in the staff console (`public.staff_set` / `staff_remove`). The person must have signed in once. Changes apply on their next request; no sign-out needed. Nobody can grant a role equal to or above their own, give an area they don't have, or touch the super admin.
- **Two-step sign-in:** the first time staff sign in to the staff console, they scan a QR code with an authenticator app. After that they enter its 6-digit code each sign-in. Without it the database treats them as a student (`aal2` is checked in every staff rule).
- **Workflow:** a rep creates a draft from the latest published version and edits rules and deadlines in forms. The preview shows validation, classes per weekday and what changed. The rep attaches the official PDF, then submits. An admin of that calendar (or the super admin) publishes it, which assigns the next version number, or rejects it with a note. Published versions can't be changed. Every step is recorded in `audit_log` with its area.
- **Students:** the app checks for a newer published version on start, on reconnect, when the tab regains focus, and every 6 hours. This works even without an account. It then shows **"Calendar updated: what changed"**: the rule changes, any of their classes added or removed, and new conflicts with their assessments.
- `data/calendars/uiu-263.json` is seeded as published version 1 by the Phase 3 migration (`scripts/seed-calendar-sql.mjs`). `node scripts/check-migrations.mjs` applies every migration to an in-process Postgres for a quick check.

## Registration slip import (Phase 4, partial)

Courses → **📄 Import slip**. pdf.js reads the PDF in the browser (`src/import/pdf.ts`): the file is never uploaded, and the worker is precached so this works offline. `src/import/slip.ts` groups the text into lines and **removes student IDs, phone numbers and emails before parsing**. It then finds course codes, sections, titles, weekdays and time ranges. The editable preview links rows to section templates; nothing is saved until the student confirms.

**Still needed:** a redacted sample UIU slip. The current reader is generic and has only been tested on synthetic PDFs. Once a sample is available, add it as a test fixture and tune `detectCourses` to the real layout. Manual entry remains available either way.
