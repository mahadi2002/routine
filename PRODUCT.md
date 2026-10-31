# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Students of United International University (UIU)**: undergraduate (trimester), graduate (trimester) and B.Pharm (semester).
  - Mostly on phones, often on the move between classes, sometimes offline.
  - Two jobs: set up their routine once at the start of the term, then check today's classes, CTs, assignments and deadlines every day until finals.
- **Staff**: the owner (super admin), area admins and reps.
  - They publish and revise the official academic calendar in a separate staff console.
  - Staff accounts are not student accounts. A staff member who is also a student uses a second, student account.

## Product Purpose

রুটিন is an unofficial trimester planner for UIU students.

A student adds their courses once. The app builds every class of the term from the official academic calendar. Through the term, the student adds CTs, assignments, presentations, project updates, mids, finals and their own tasks, and tracks what is done and what was missed.

Success means a student never misses a class change or a deadline because the calendar moved. It also means they reach the end of the term with nothing failed and feel good about it.

It replaces a single-page tracker (tanvir64.github.io/Academic-Calendar-Tracker) that hard-coded 48 classes and had no accounts.

## Positioning

The benchmark is Google Calendar, which রুটিন should match on speed of adding events, repeat rules and views. It beats Google Calendar on academic awareness, all four points confirmed by the owner:

- **Knows UIU's calendar.** Holidays, exam windows, suspensions and make-up days apply to the student's classes automatically, and update when UIU revises the calendar. The student is told what changed.
- **Offline and private.** Everything lives on the device. An account only syncs it, and the student ID is never shared.
- **Made for UIU routines.** It has every programme's curriculum and course list, UIU slot times, and an import from the registration slip, so setup takes minutes.
- **Keeps you on track.** It tracks missed tasks, rewards finished work, and congratulates the student at the end of a term with nothing failed.

## Operating Context

- **Terms and calendars.**
  - Trimesters are coded `<yy><1|2|3>`, e.g. 263 = Fall 2026.
  - Each term has its own official calendar series: undergraduate, graduate and pharmacy.
- **Class times.** Classes repeat on Bangladesh day pairs (Sat+Tue, Sun+Wed, Sat–Thu). The week starts on Saturday, and Friday is the weekend.
- **Registration slip.** At registration, students get a slip (PDF) listing their course codes, sections, times and rooms.
- **Assessment types.** CT (class test), assignment, presentation, project update, lab task or report, lab exam or viva, mid, final.
- **Time zone.** Asia/Dhaka only.
- **Staff work.** Staff draft a calendar from the official UIU PDF, preview its effect on classes, submit it, and an admin publishes it.

## Capabilities and Constraints

- Installable PWA that works offline. Data is stored on the device (IndexedDB), with optional account sync (Supabase).
- Exports: PDF routine, PNG wallpaper, CSV, `.ics`.
- Responsive from 320px to 2560px+: no horizontal page scroll, and tap targets of at least 44px.
- **Planned (redesign build steps 3–9):**
  - onboarding, with programme, curriculum batch, current term number and student ID required;
  - a home feed with reward messages;
  - three timing modes for tasks (a time period, a start-to-end duration, a deadline) and missed-task tracking;
  - an end-of-term check-in;
  - a credit and CGPA tracker, and degree progress;
  - class and task reminders;
  - a developer acknowledgement page with a "buy a coffee" option;
  - a Bangla interface.
- Payment details on the developer page are static text only. The app never processes payments.

## Brand Commitments

- **Name:** রুটিন. Written in Bangla script in the UI; "routine" in code and URLs.
- **Unofficial.** It must say so (footer and about page), and must never use UIU's logo or branding.
- **Voice: a warm senior.** Plain, friendly and encouraging, in short sentences with no slang, and a little warmth in rewards.
- **Language:** English is the default interface language, with a Bangla interface planned.

## Evidence on Hand

- **Official data:**
  - academic calendars: `data/calendars/*.json`, imported from the owner's `UIU_Academic_Calendars_2025-2026.xlsx`;
  - programmes and curricula: `data/uiu/catalog.json` and `data/uiu/courses/*.json`, from `UIU_All_Programs_Curricula_FINAL.xlsx`.
- **Developer details** for the acknowledgement page: the owner's social handles and portfolio (mahadihasantanmay.com), and bKash/Nagad/Rocket and bank details, all supplied by the owner.
- **No testimonials, user counts or endorsements exist.** Do not invent them.

## Product Principles

1. **The calendar is the truth.** Classes come from the official rules, never from a list someone typed. When UIU changes the calendar, students see what changed.
2. **Daily glance first.** The most common visit is a few seconds on a phone, so today's classes and the next deadline come before everything else.
3. **The student's data is theirs.** Offline by default, private by default, and an account only syncs.
4. **Encourage, never nag.** Missed work is shown honestly, and finished work is celebrated warmly.
5. **Staff and students never share a screen.** Each gets only the tools for their job.

## Accessibility & Inclusion

- Real buttons, and everything reachable by keyboard.
- Focus stays inside dialogs.
- Meaning never relies on colour alone: every coloured item also has an icon or label.
- WCAG 2.2 AA contrast in both themes.
- Respect reduced motion.
- Bangla and English text must both render well.
