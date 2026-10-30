# রুটিন (Routine) — Plan v1.1 (final)

> **রুটিন** (Latin spelling "routine", used for the repo and code) is an
> unofficial trimester planner for university students. It starts with United International
> University (UIU), Fall 2026 (trimester 263). It is **not** an official UIU product: do not
> use UIU's logo or branding, and say "unofficial" in the footer and about page.

It replaces https://tanvir64.github.io/Academic-Calendar-Tracker/: a single HTML file that
hard-codes 48 classes, stores data in localStorage, and has no login.

## Product summary

- **Admins** (the owner plus trusted reps) publish the official academic calendar for each
  trimester as a set of rules, and publish a new version when it is revised.
- **Students** add their courses once at the start of the trimester. The app builds every
  class date from the rules. Through the trimester, students add CTs, assignments, project
  updates, presentations and mid/final dates as they are announced, plus their own
  events and tasks.
- **Google Calendar is the quality benchmark**: match it on how fast events are added, on
  repeat rules and on views, and beat it on academic awareness.

## Tech stack

| Area | Choice |
|---|---|
| App | React + Vite + TypeScript (strict) |
| Styling | Tailwind CSS (built, no Play CDN), dark mode |
| Local storage | Dexie (IndexedDB), offline-first |
| PWA | vite-plugin-pwa (installable, works offline) |
| Repeating dates | `rrule` (RFC 5545 RRULE / EXDATE / RDATE) |
| Backend (Phase 2+) | Supabase: Auth (Google + email magic link), Postgres, row-level security, Edge Functions |
| Hosting | Cloudflare Workers static assets (Cloudflare now recommends Workers over Pages for new sites) |
| PDF reading | pdf.js (`pdfjs-dist`), runs in the browser |
| Exports | PDF routine, PNG wallpaper, CSV, `.ics`, all generated in the browser |
| Tests | Vitest (unit tests for the engine) + Playwright (end-to-end) |
| Time zone | Asia/Dhaka only. Store dates as local `YYYY-MM-DD` and times as `HH:mm` |

## Core design: store rules, not a list of dates

1. Each course session is a weekly repeat (RRULE) running from the trimester's start date to its end date.
2. Official calendar rules are applied in this order:
   - `HOLIDAY`, `BREAK`, `SUSPENSION`, `EXAM_WINDOW` → remove the date (EXDATE) for every class
   - `MAKEUP_DAY` (from a weekday → to a date) → copy that weekday's whole schedule to the date (RDATE)
   - `MOVE_COURSE` → move a single course's class to another date
3. The student's personal changes come last: cancelled, extra, or moved, using the edit
   scopes **this one / this and following / all**.
4. Student data (attendance ticks, notes, assessments) is keyed by **(courseId, date)**, so
   regenerating the dates after a calendar revision never loses it.
5. Because the model is RRULE-based, `.ics` export and the calendar feed match it exactly by design.

Repeat shortcuts suit Bangladesh: **Sat+Tue, Sun+Wed, Sat–Thu**, etc. Do not copy Google's Mon–Fri "every weekday".

## Colours and icons

- Every **course** has a colour picked by the user (it represents the course: left stripe and chip).
- Every **event type** has its own colour **and** icon, also picked by the user. Defaults:
  CT 📝, Assignment 📄, Presentation 📊, Project update 🔄, Mid 🎯, Final 🏁,
  Lab task / report 🧪, Lab exam / viva, Task ✅, Custom event.
- **Uniqueness rule:** no colour may be used by two items. This applies across all courses and
  event types together. When a user picks a taken colour, offer "Used by CT. Swap?".
- Official items (holidays, payments, exam windows) use fixed system styles.
- Use a curated palette with automatic contrast (text switches between dark and light). Icons are
  always shown, so meaning never depends on colour alone. Every export includes a colour legend.

## Courses

- A course has: code, title, section, teacher, and one or more **sessions** (days, start and end time, room).
- **Theory** and **lab** are separate course types, and a lab has its own course code.
  - Theory assessment types: CT, assignment, presentation, mid, final.
  - Lab assessment types: lab task, lab report, project update, lab exam/viva, lab final.
- Linking is suggested automatically: when a lab's code and title match a theory course,
  ask "Link to CSE 1111?". A linked lab uses a lighter shade of the theory course's colour.
- Attendance is tracked per course, with a **configurable** minimum % and a warning when a student gets close to it.

## Events and tasks

- **Assessments** are linked to a course, with a type, date and optional time. Postponing one keeps
  a "postponed from <date>" history.
- **Custom events** have a time, an optional course link, an optional repeat, all-day or timed, and a category.
- **Tasks** have a due date, a checkbox, a priority and optional subtasks. They cover other
  university work (club, TA/job, personal, study).
- **Categories and courses are layers** that can be shown or hidden, like Google Calendar's calendars.

## Conflict warnings

- A calendar revision puts a holiday on a student's assessment → "Your CT for CSE 1111 is now on a holiday."
- A course's mid or final is outside the official exam window → warning.
- Two of the student's exams overlap → warning.

## Views

Today · Week · Month · Agenda · Trimester overview. Search. Mobile-first.

## Platform: a responsive website first, mobile apps later

রুটিন is a **website** (installable as a PWA) until development is final. Native mobile apps
are a separate later phase (Phase 6). To make that move cheap, keep `src/engine/` and the data
layer framework-agnostic TypeScript with no DOM or React imports, so a mobile app can reuse them.

### Responsive design: it must not break or look inconsistent on any screen

**Supported range:** from 320px phones to 2560px+ ultrawide monitors, in portrait and landscape,
including tablets, foldables, 200% browser zoom and enlarged system font size.

| Layout | Width | Navigation | Calendar behaviour |
|---|---|---|---|
| Phone | < 640px | Bottom tab bar | Week view becomes a swipeable day strip + list; Month shows dots and opens a day sheet; dialogs become bottom sheets |
| Tablet | 640–1023px | Collapsible side rail | 3–5 day grid; Month shows event chips |
| Desktop | ≥ 1024px | Sidebar with layer toggles | Full week grid + detail panel |
| Wide | ≥ 1600px | Same as desktop | Content stays at a comfortable max width; extra space goes to the detail panel, never to stretched cards |

**Rules**
- Use fluid layouts only: no fixed pixel widths or heights for content. Type and spacing scale with `clamp()`; cards use container queries.
- **No horizontal page scroll at any width.** The only allowed horizontal scroll is inside the week grid, with the time column sticky.
- Tap targets are at least 44×44px. Respect notch safe areas (`env(safe-area-inset-*)`). Use `dvh` instead of `vh` for full-height areas.
- Long course titles, rooms and Bangla text wrap or truncate with a tooltip. They never overflow.
- Components look and behave the same at every size: the same colours, icons, spacing scale and order of actions.
- Print stylesheet for the routine and agenda.

**Testing:** a Playwright test at 320, 375, 414, 768 (portrait and landscape), 1024, 1280, 1440, 1920 and
2560px checks for no horizontal overflow and that nothing overlaps or gets clipped, and takes screenshots of every main view.

## Downloads (all generated in the browser)

| Format | Use |
|---|---|
| PDF weekly routine (grid) | Print or share |
| **PNG wallpaper** (common phone sizes, light/dark, this week or full routine) | Lock screen |
| PDF/CSV agenda | "All my CTs this month" |
| `.ics` | Import into Google or Apple Calendar |

Filters: date range · courses · event types · theory/lab · include official events · include
completed · show room/teacher. Users can save filters as presets.

## Google Calendar benchmark

- **Match:** quick create, then "more options"; repeat rules with edit scopes; layers;
  Day/Week/Month/Agenda; search; reminders (after launch); mobile usability; works offline.
- **Exceed:** holidays and makeups applied automatically; attendance %; exam windows;
  conflict warnings; theory/lab structure; section templates; filtered routine downloads.
- **Skip:** guests and invitations, meeting scheduling, sharing calendars with arbitrary people,
  multiple time zones, email reminders.
- **Quality bar:** adding a CT takes **3 taps or fewer**. A full trimester setup takes **under 2 minutes**.

---

## Phases

### Phase 1: Core app (works offline, no account)
- Data model: institution → trimester → calendar version → rules; courses, sessions,
  assessments, events, tasks, categories, colour settings
- RRULE engine with official rules, personal changes and edit scopes
- Course entry (theory/lab, lab linking), colour system with the uniqueness rule, event-type icons
- Assessments with postponement history, custom events, tasks, layers
- Conflict warnings, attendance %, all views
- Filtered downloads: PDF, PNG wallpaper, CSV, `.ics`, with saved presets
- JSON export/import, PWA, dark mode
- Fall 2026 (263) calendar written by hand as a data file (`data/calendars/uiu-263.json`)
- Responsive layouts for every view (see "Responsive design")
- ✅ **Done when:** the engine reproduces the 48-class Fall 2026 schedule from the old site
  exactly (Vitest fixture), the app works offline after installing, and the responsive
  Playwright test passes at every listed width

### Phase 2: Accounts, sync and section templates
- Supabase Auth (Google + email magic link). Local data first, then background sync, newest edit wins per record, deletions marked rather than erased
- New visitors land on a sign-in screen first, with "Continue without an account" (offline-only mode stays available)
- Row-level security: a user can only read and write their own rows
- **Section templates** keyed by (trimester, course code, section): the first student publishes one,
  others adopt it in one tap, anyone can press "report wrong", and reps can mark it verified. Templates hold no personal data
- Account deletion and a privacy page
- ✅ **Done when:** an edit made offline on a phone appears on a laptop after reconnecting, and RLS tests prove isolation between users

### Phase 3: Admin rule editor
- Roles: `admin` (owner) and `editor` (reps). Editors draft changes, the admin approves, and a new **calendar version** is published
- Form-based rule editor with a preview of the calendar it produces, plus an audit log
- Each version has the official PDF attached for reference
- "Calendar updated: what changed" notice for students, and conflict checks against their dates
- Moon-dependent holidays can be marked *tentative*
- ✅ **Done when:** a rep drafts the Fall 2026 calendar, the admin approves it, and students see the change notice

### Phase 4: Reading the registration slip in the browser
- pdf.js reads the slip on the device. The PDF is never uploaded, and student IDs are never stored
- An editable preview links courses to existing section templates. Manual entry stays as the backup
- ⚠️ **Needs a redacted sample UIU registration slip** before building

### 🚀 Public launch (target: start of the Spring 2027 trimester; Phase 1 beta for classmates during Fall 2026)

### Phase 5: after launch
- Subscribable calendar link (webcal, Supabase Edge Function), with reminders set per event type
- Optional web push, drag-to-move on desktop, shared section assessment suggestions (suggest-only)

### Phase 6: Mobile apps (after the website is final)
- Android and iOS apps reusing `src/engine/` and the data layer. Choose the approach then
  (wrap the web app with Capacitor, or build natively with React Native/Expo)
- Native notifications, home-screen widget for today's classes, offline sync with the same Supabase backend

### Backlog
AI/PDF reading of the academic calendar · CGPA and marks tracking · Bangla text · other universities

## Reference data
- Old site: https://tanvir64.github.io/Academic-Calendar-Tracker/ (source: `tanvir64/Academic-Calendar-Tracker`, `index.html`)
- Official PDF in that repo: `Revised Academic Calendar_263_26.10.26.pdf`
- Fall 2026 (263): classes Oct 27 2026 – Jan 20 2027; mid-terms Dec 5–12; classes suspended Jan 21–24;
  finals Jan 25 – Feb 1 2027; holidays Nov 7, Dec 16, Dec 25, Jan 24 (Shab-e-Barat, tentative);
  Thursday makeups: Nov 5 (SAT), Nov 12 (SAT), Nov 26 (SUN), Dec 17 (WED), Dec 31 (SAT)
