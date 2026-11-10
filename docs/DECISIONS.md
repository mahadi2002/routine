# Decisions to confirm

Choices made where `PLAN.md` was silent or ambiguous. Each is built and tested, but the owner hasn't confirmed it. Tick the box to confirm a choice; for a change, write it next to the item.
**Risk** = how much rework a later change would cost.

## Phase 1: core app

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **A makeup day replaces that date's own classes.** A Thursday "Regular Saturday class" runs Saturday's schedule, and that Thursday's classes are dropped. The old site had no Thursday classes to check against. | Both schedules run that day | **High**: changes class counts and attendance |
| [ ] | **"Lab task / report" is one event type**, and a lab final uses the Final type, labelled "Lab final". | Separate Lab task, Lab report and Lab final types | Medium |
| [ ] | **Exam-window warnings only cover theory mids and finals.** Lab finals are usually held in class weeks. | Warn for lab finals too | Low |
| [ ] | **Colour uniqueness also covers task and event categories**, not just courses and event types. | Courses and event types only | Low |
| [ ] | **Attendance % = present ÷ ticked classes.** "Absences allowed" is counted against all classes in the trimester. | Count unticked past classes as absent | Medium |
| [ ] | **Overlapping exams** = CT, mid, final or lab exam whose times overlap, or that fall on the same day when one has no time. | Times only | Low |
| [ ] | **`.ics`:** one series per session (RRULE + EXDATE + RDATE). Moved classes and repeating custom events are exported as single events. | Every class as a single event | Low |
| [ ] | **PDFs are drawn on a canvas**, so emoji and Bangla render, but the text can't be selected. | Real PDF text (no emoji, needs a Bangla font) | Low |
| [ ] | **The week starts on Saturday.** Friday shows in the desktop week grid only when something is on it. | Sunday start | Low |
| [x] | **Classes end 20 Jan 2027** (taken from `PLAN.md`; the official PDF doesn't state it outright). | — | **High** if wrong: please check |
| [ ] | **No UIU class-slot time presets**, because the slot times couldn't be verified. | Add presets (needs the official slot list) | Low |

## Phase 2: accounts and sync

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [ ] | **One generic `records` table** (table, id, JSON) instead of one table per entity. The server can't query inside student data. | One Postgres table per entity | **High** to change later |
| [ ] | **Newest edit wins, using the device's clock**, with clocks clamped to at most 5 minutes ahead of the server. | Per-field merge | Medium |
| [ ] | **Section templates can be read without signing in.** Publishing and reporting need an account. | Signed-in users only | Low |
| [ ] | **Templates include the teacher's name** (about the course, not the student). | Leave teachers out | Low |
| [ ] | **On sign-out the student chooses** whether to keep or remove the data on the device. | Always remove | Low |

## Phase 3: calendar admin

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [ ] | **Each calendar version is one JSON document**, an immutable snapshot. | Rows per rule | Medium |
| [ ] | **Admins (of that calendar) and the super admin can draft and publish directly.** Reps must submit for approval. | Admin must also go through a draft | Low |
| [x] | ~~Role changes go through admin-only database functions; a new role applies on the next token refresh.~~ Replaced by staff roles v2 (below). | — | — |

## Staff roles v2 (31 Oct 2026)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **Three tiers: super admin (the owner, exactly one), admins, reps.** Chosen by the owner. | Two tiers | Low |
| [ ] | **Admins publish calendars in their own areas without the super admin's approval.** Every publish is audited. | Super admin approves every publish | Medium |
| [ ] | **Areas are calendar series and course-code prefixes.** Section templates have no programme, only a course code, so template moderation follows the subject (CSE, PHY…). Programme catalogs move into the database in a later PR. | Areas by programme | Low |
| [ ] | **Two-step sign-in (TOTP) is required for every staff power**, checked as `aal2` in the database rules. | Optional 2FA | Low |
| [ ] | **Roles live in `staff` tables, not the token**, so removals apply on the next request. | `app_metadata` role | Low |
| [ ] | **The super admin can only be changed with direct database access**, never through the app or API. | A transfer screen | Low |
| [ ] | **Assignments can have an end date** (e.g. the trimester's last day). | Manual removal only | Low |
| [ ] | **Calendar updates reach everyone, signed in or not.** | Signed-in users only | Low |
| [ ] | **The audit log shows user ids, not emails.** | Admin-only email lookup | Low |
| [x] | **Staff accounts are separate from student accounts** (owner, 31 Oct 2026). A staff account opens only the staff console: no planner, no profile step, and it never syncs the device's student data. A staff member who is also a student uses a second account. | One account with both | Low |
| [ ] | **Template verification is not in the staff console yet**; it moves there with the staff console redesign (build step 8). Until then subject reps can't verify templates. | Keep it in the student app | Low: no subject reps appointed yet |

## Phase 4: slip import (partial)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [ ] | **Before parsing, every digit run of 7+ and every email is removed** (IDs, phone numbers, payment references). | — | Low |
| [ ] | **A time without AM/PM before 8:00 is read as afternoon** (e.g. "1:00" → 13:00). | Ask the student | Medium until a real slip is tested |

## Deployment

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [ ] | **Cloudflare Workers static assets** instead of Pages (Cloudflare's recommendation for new sites). | Pages, as `PLAN.md` first said | Low |
| [ ] | **Strict CSP**: the site connects only to itself and the configured Supabase project. Any new outside service (analytics, fonts, a CDN) must be added in `build/headers.ts`. | Looser policy | Low |

## Accessibility and iPhone (PR #7)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [ ] | **"Sky" is now `#0369a1`** (was `#0284c7`, which gave only 4.36:1 contrast with white text; AA needs 4.5:1). No users yet, so there's no migration. | Keep the old shade | Low |
| [ ] | **Done items are struck through instead of faded**, because faded text failed contrast. A "✓ Done" badge still shows. | Fade them | Low |
| [ ] | **iPhone Safari users who aren't signed in see a one-time notice** that Safari deletes data after 7 days without a visit, with the Add to Home Screen steps. | No notice; Settings only | Low |
| [ ] | **The app asks the browser to keep its data** automatically only when opened as an installed app. Otherwise it's a button in Settings (Firefox shows a permission prompt). | Ask on every start | Low |

Confirmed by the owner on 30 Oct 2026: makeup days (the calendar names the weekday that runs) and the 20 Jan 2027 class end (classes are suspended 21–24 Jan, finals from 25 Jan).

## Sign-in first (PR #11)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **New visitors see a sign-in screen first, with "Continue without an account".** Chosen by the owner. Skipping is remembered on that device; signing in later stays in Settings. | Sign-in required | Low |
| [ ] | **The welcome screen never shows when a sign-in is saved on the device**, even if it has expired while offline, or while a sign-in link is completing. | Wait for the server to confirm the session | Low |
| [ ] | **"Continue with Google" is hidden until `VITE_AUTH_GOOGLE=1`** (set once the Google provider is configured in Supabase), so nobody hits a "provider not enabled" error. | Always show it | Low |


## Redesign (PRs #12–#17)

Six packages, merged in order: #12 navigation and icons, #13 Today, #14 profile and departments, #15 course pages, #16 forms and export, #17 accounts.

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [ ] | **One "Calendar" menu item with a Day / Week / Month / Agenda / Trimester switcher**; it reopens the last view used on that device. Old links (`#/week`, `#/downloads`) still work. | Separate menu items | Low |
| [ ] | **Line icons (lucide-react, bundled) for the interface; emoji kept** for official calendar markers, the Trimester grid and anything the student picks, because the exports draw them as text. | Icons everywhere | Low |
| [ ] | **Today shows the next class, one-tap attendance for today's classes, "Due soon" (14 days: assessments, tasks, official deadlines) and attendance alerts.** Any class today can be marked, even before it starts. | Mark only after the class starts | Low |
| [x] | **A profile is required before using the app** (name, programme, student ID), also without an account. Chosen by the owner; the admission trimester was dropped (owner, 30 Oct) because calendars are refreshed every trimester. | Optional profile | Low |
| [ ] | **The department picks the academic calendar** (`undergraduate` → `uiu-<code>`, any other series → `uiu-<code>-<series>`). If that calendar isn't bundled, the undergraduate one stays and the student is told. | — | Medium until all calendars are added |
| [x] | **All 18 programmes with their curricula and course lists, and the Fall 2026 graduate and B.Pharm calendars**, imported from the owner's spreadsheets by `scripts/import_uiu_data.py` (`data/uiu/catalog.json`, `data/uiu/courses/<programme>.json`, `data/calendars/uiu-263-graduate.json`, `uiu-263-pharmacy.json`). Each programme's course lists are a separate chunk, loaded only for the student's own programme. BPharm follows its own "pharmacy" series (the undergraduate calendar does not list it). Fixed on import: lost dashes, and Christmas printed as 2027 in the undergraduate and graduate calendars. Elective slots ("GED OPT1", "CE 42XX") are left out; courses with two codes are listed under both. | — | Done |
| [ ] | **The profile syncs as a private setting** (owner-only `records` rows), not a separate `profiles` table: one source of truth, the same rules as the rest of the student's data. | A `profiles` table | Low |
| [ ] | **The student ID is private**: on the device and in the student's own synced data only; never in templates, exports or the audit log. | — | Low |
| [ ] | **Labs are shown inside their theory course's card and page.** A lab whose theory course is missing gets its own card. | Separate cards | Low |
| [ ] | **Export asks for the format first** (routine PDF, wallpaper, .ics, list); filters live under "Customise". | All options on one page | Low |
| [ ] | **A new assessment takes the class time on its date**, and conflicts (holiday, exam window, two exams) are shown in the form before saving. Saving is still allowed. | Block saving on conflicts | Low |
| [ ] | **Makeup-day classes show "Online"** (the official calendar marks these days "online"). `.ics` exports still use the regular room. | — | Low |
| [ ] | **Accounts: email + password by default, email link as a fallback, Google when enabled.** Passwords need ≥10 characters, with a strength hint. After a Google or email-link sign-in, the app offers once to set a password. | Magic link only | Low |
| [ ] | **Profile photos: a private `avatars` bucket (`<uid>/…`, 1 MB, JPEG/PNG/WebP), resized on the device.** The photo is downloaded with the session and shown as a `blob:` URL, so the CSP's `img-src` needs no new host. | Signed URLs plus the storage origin in `img-src` | Low |
| [ ] | **A publisher can show their display name on a shared template; off by default.** Only the publisher can set it (database trigger). | Never show names | Low |
| [ ] | **Password reset uses the PKCE flow**, so the reset link must be opened in the same browser that asked for it. | Email template with `token_hash` | Medium |


## Accounts, required login and encrypted data (Nov 2026, updates 1–3)

> **Superseded (10 Nov 2026):** student data is no longer encrypted. It is saved plain with the account (private to it
> by row-level security), restored on sign-in, removed from the device on sign-out, and a device unused for a day is
> signed out. New sealed writes are refused (`private.body_allowed`). The encryption rows below are kept as history.

Decided with the owner on 3 Nov 2026 after the in-depth audit.

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **রুটিন needs an account.** "Continue without an account" is gone; signed-out visitors see only sign-in, Privacy, Terms and About. A device with a routine from before is asked to sign in, can save a JSON copy first, and its data moves into the account. Builds without a Supabase project (local development) stay local-only. Replaces the earlier "Continue without an account" decision. | Optional accounts | Medium: first use needs a connection |
| [x] | **Only UIU addresses can make an account** (`uiu.ac.bd` and subdomains), enforced by a trigger on `auth.users` for every sign-up path, including Google. The super admin can allow a non-UIU address (staff). Accounts from before keep working. | Any email or Google account | Low |
| [x] | **The programme comes from the student email domain** (`@bscse.uiu.ac.bd` → BSCSE). Confirmed on UIU's IT pages: bscse, bsds, bsce; the rest follow the same rule (degree abbreviation, lowercase) and are marked unconfirmed in `public.programme_email_domains`. The student can change it. | Ask every time | Low |
| [x] | **Usernames** (3–30, letters/digits/dots/underscores, start with a letter, stored lowercase, reserved names, change once per 30 days, old name held 30 days) **and username sign-in through the `sign-in-username` edge function**, so the email stays on the server and unknown names and wrong passwords get the same answer. | Email only | Low |
| [x] | **An intake batch in setup** (Spring/Summer/Fall + year; Spring/Fall for B.Pharm) fills in the curriculum and current term. | Curriculum and term by hand | Low |
| [x] | **End-to-end encrypted student data.** Each account has one data key (AES-GCM 256) made on the device; the server holds it only wrapped with the account password and with a recovery code shown once at setup (PBKDF2-SHA256, 600,000 rounds; test builds use fewer via `VITE_KDF_ITERATIONS`). Records leave the device sealed; once an account has a key, the server refuses unsealed bodies. Lose both password and recovery code and the data can't be recovered by anyone. Chosen over storing data in Google Drive (would need a Google account for everyone and break the calendar feed) and over a server-held key (the server could still read it). | Google Drive; server-held key | Medium: lost secrets mean lost data |
| [x] | **Unlock on each open.** On the device the data is one sealed snapshot per account (`routine-vault`); the app works from an in-memory database and the key lives only in memory, so every visit asks for the password or recovery code (offline too: the wrapped key is cached on the device). A key stored on the device would sit on disk next to the data and protect almost nothing. | Stay unlocked on the device | Low: one extra step per visit |
| [x] | **The calendar feed is built by the app** and uploaded to the student's private folder in the `calendar-feeds` bucket; the feed function serves that file. That file is not encrypted (calendar apps must read it), and the Privacy page says so. | Server reads records | Low |
| [x] | **Rollback copy:** `private.records_before_encryption` kept every record as it was before encryption. Dropped on 10 Nov 2026 with the copies from removing encryption, once no account held encrypted data. | No copy | Low |

## Staff console redesign (Nov 2026, update 5)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **Sections by job:** Overview · Academic (calendars, section templates, programmes and courses) · Inbox · Content · People (team, student accounts) · Audit log. The console opens on Overview, which counts only what the viewer's role and areas can see. | Keep one tab per tool | Low |
| [x] | **Console areas** are a third kind of staff scope (`area`: `catalog`, `content`, `people`), checked by the same `private.can()`. Reps draft programmes, courses and announcements; admins of the area publish; student accounts need an admin. Every change goes in the audit log. | Super admin only | Low |
| [x] | **Programmes and course lists are published versions in the database** (`catalog_versions`, `catalog_course_files`). A version stores the whole catalog plus only the programmes whose course lists were edited; for each programme the newest published file wins, else the bundled one. Staff see problems before saving and a list of changes before publishing; published versions never change. The app applies the saved published copy at start-up and fetches a newer one for the next open, so the bundled copy stays the fallback offline or when nothing is published. | Edit the JSON in the repo and redeploy | Medium: a wrong publish reaches students on their next open (publish a corrected version to undo) |
| [x] | **Announcements** are plain text (web addresses become links, nothing is read as HTML), aimed at every student or chosen programmes and intakes, with a start and optional end time. Students dismiss them per device. | Rich text; push notifications (later, with update 7) | Low |
| [x] | **Student accounts:** people admins search by username or email (3+ characters) and suspend or restore with a reason; suspending signs the student out everywhere. Staff can't browse a student's routine; only a super admin can download one student's data, with two-step sign-in and a stated reason, and every download is in the audit log. Staff accounts are changed on the Team page only. | Read student data for support | Low |

## Feedback workflow (Nov 2026, update 6)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **Students follow up and reopen.** A student adds a message to their own report; on a resolved or closed report that reopens it (back to "in progress" when someone is assigned, else "new"), within 30 days of its last change, through `feedback_follow_up()`, which checks the sender. Their messages are marked as theirs and show to the team as "New message"; at most 10 a day. | Reports are final once closed | Low |
| [x] | **Assignment:** any admin handling reports assigns a report to an admin (or nobody); the inbox filters by "Assigned to me" and "Nobody yet". Audited. | Free-for-all inbox | Low |
| [x] | **Internal notes** on a report: the team only, never shown to students, can't be edited or deleted, audited. | Notes in replies | Low |
| [x] | **Reply notifications** stay in the app (a dot on Feedback, a one-time note, "New reply" in My reports). Phone push notifications come with update 7. | Email | Low |

## Student planning features (Nov 2026, update 7)

| ✓ | Decision | Alternative | Risk |
|---|---|---|---|
| [x] | **Deadlines:** official dates whose wording marks a deadline (advising, registration, drop, withdrawal, installments, fines) show on Today for the next 14 days, even with the official layer hidden, and get their own reminder setting (default 3 days, 1 day and the morning of). Teachers' grade submission dates are left out. | Treat all official dates alike | Low: a new wording could be missed |
| [x] | **Degree page** (`#/degree`, from Profile): the course record comes from end-of-term check-ins plus results the student marks (a later term replaces an earlier one; their own mark wins). The audit groups courses by the curriculum's requirement groups; a group is complete on its stated credits, else when every course is passed. All of it stays in the student's own records. | Server-side transcript | Low |
| [x] | **Next-term planner:** courses not passed and not being taken, with prerequisites from the curriculum (courses taken now count as met). Load check from UIU policy: at least 9 credits (graduate 6; 6 on probation). No maximum is enforced: none is published. | Enforce a maximum | Low |
| [x] | **Warnings** follow UIU's Probation Policy (effective Spring 2025): below a 2.00 CGPA, probation; three notices in consecutive terms; the 60-credit (graduate 15) distinction; at least 6 credits. Maximum duration 7 years (graduate 5). | — | Low |
| [x] | **Retakes** are ranked by CGPA gain assuming the new grade replaces the old; the page says so, since UIU's pages don't state it. The graduation checklist ticks credits, CGPA, requirement groups, outstanding Fs and the internship/project; clearance is left as "check with UIU". | — | Low |
| [x] | **BSCSE prerequisites** come from the Spring 2021 and Spring 2023 curriculum PDFs (`scripts/import-cse-prerequisites.mjs`), keeping only codes in the same batch's list. The Summer 2026 PDF's prerequisite table extracts with its columns out of order, so that batch has none yet. | Hand-enter them | Medium: the current batch's planner can't check prerequisites |
| [x] | **Phone notifications without the server reading them.** Each device works out its next 7 days of reminders, encrypts each for its own browser (Web Push message encryption, RFC 8291) and uploads ciphertext with send times; `push-send`, called every minute by `pg_cron`, signs with VAPID and forwards it. Subscription keys never leave the device. Setup: docs/PUSH.md. | Server works out the schedule (it would have to read every record); a native app | Low: a student who doesn't open the app for a week runs out of scheduled reminders |
| [x] | **What's new** on Today: a non-modal floating card with each release's new features, improvements and fixes (`data/whats-new.json`), shown once per student across devices, all past entries in Settings. Every user-facing change adds an entry. | Release notes page only | Low |
| [ ] | **Exam routine per section and offered-section finder:** staff enter them in the console once UIU announces them each term (next). | — | — |
