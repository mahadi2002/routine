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
| [ ] | **The admin can draft and publish directly.** Editors (reps) must submit for approval. | Admin must also go through a draft | Low |
| [ ] | **Role changes go through admin-only database functions.** A new role applies on the user's next token refresh or sign-in. | Edge Function | Low |
| [ ] | **Calendar updates reach everyone, signed in or not.** | Signed-in users only | Low |
| [ ] | **The audit log shows user ids, not emails.** | Admin-only email lookup | Low |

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

