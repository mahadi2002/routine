---
name: রুটিন (Routine)
description: Khata, the student's ruled exercise book. Paper and ink, hairline rules, ink-blue actions, and red only for exams.
colors:
  paper: "#f7f8f4"
  paper-raised: "#fbfcf8"
  paper-wash: "#eef0e9"
  rule: "#d6d9cf"
  margin-rule: "#a9b6ea"
  line-strong: "#7d837c"
  ink: "#16181d"
  ink-muted: "#555b64"
  accent: "#2347d5"
  accent-on: "#ffffff"
  accent-soft: "#e3e8fb"
  exam: "#d7263d"
  exam-soft: "#fbe4e7"
  exam-text: "#ae1a30"
  danger: "#b3261e"
  warn-bg: "#fbf0d0"
  warn-text: "#5f4200"
  board: "#141b19"
  board-raised: "#1a2421"
  board-wash: "#22302b"
  board-rule: "#2f3e38"
  board-margin-rule: "#4f639f"
  board-line-strong: "#74867e"
  chalk: "#e8ece4"
  chalk-muted: "#a8b3ac"
  chalk-blue: "#9db2ff"
  chalk-blue-on: "#0e1530"
  chalk-blue-soft: "#263257"
  chalk-red: "#ff8a95"
  chalk-red-soft: "#47232a"
typography:
  display:
    fontFamily: "Hind Siliguri, system-ui, sans-serif"
    fontSize: "clamp(1.375rem, 1.2rem + 0.8vw, 1.875rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  heading:
    fontFamily: "Hind Siliguri, system-ui, sans-serif"
    fontSize: "clamp(1.0625rem, 1rem + 0.3vw, 1.25rem)"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Hind Siliguri, system-ui, sans-serif"
    fontSize: "clamp(0.9375rem, 0.9rem + 0.15vw, 1rem)"
    fontWeight: 400
    lineHeight: 1.55
  small:
    fontFamily: "Hind Siliguri, system-ui, sans-serif"
    fontSize: "clamp(0.8125rem, 0.79rem + 0.1vw, 0.875rem)"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Hind Siliguri, system-ui, sans-serif"
    fontSize: "clamp(0.8125rem, 0.79rem + 0.1vw, 0.875rem)"
    fontWeight: 600
rounded:
  sm: "2px"
  md: "6px"
  sheet: "12px"
spacing:
  space: "clamp(0.75rem, 0.6rem + 0.6vw, 1.25rem)"
  tap: "44px"
  bar: "56px"
components:
  button:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "{spacing.tap}"
    padding: "0 14px"
  button-hover:
    backgroundColor: "{colors.paper-wash}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-on}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "{spacing.tap}"
  input:
    backgroundColor: "{colors.paper-raised}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "{spacing.tap}"
    padding: "8px 12px"
  official-tile:
    backgroundColor: "{colors.paper-wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    size: "36px"
  exam-tile:
    backgroundColor: "{colors.exam-soft}"
    textColor: "{colors.exam-text}"
    rounded: "{rounded.md}"
    size: "36px"
  top-bar:
    backgroundColor: "{colors.paper}"
    height: "{spacing.bar}"
  sheet:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.sheet}"
---

## Overview

The app is the student's khata: the ruled exercise book every UIU student carries. The page is paper, the text is ink, and sections are ruled off by hairlines, not boxed into cards. Every action is written in one ink-blue. Red is the teacher's pen, kept for CTs, mids and finals. The dark theme is the classroom blackboard: chalk on slate, a place of its own rather than an inverted page.

This is an Operate surface: a few seconds on a phone between classes. Expression lives in precise details (the double margin rule, the ink tick on the current page, the colour mark beside a course name), never in decoration that slows the glance. Tokens live in `src/index.css` (`:root` for paper, `.dark` for the blackboard). The theme state is in `src/ui/theme.ts`, and the top-bar menu is `src/ui/themeToggle.tsx`.

## Colors

Restrained: neutrals plus one accent, with one reserved signal colour.

- **Paper** `#f7f8f4` is the page. `paper-raised` `#fbfcf8` is used only under controls (buttons, fields). `paper-wash` `#eef0e9` is used for hover and for official-calendar tiles.
- **Ink** `#16181d` is for text. **Muted ink** `#555b64` is for secondary text (6.5:1 on paper).
- **Rule** `#d6d9cf` is the hairline between sections and rows. It is decorative, so its low contrast is intended.
- **Line strong** `#7d837c` is for edges that must be seen: input borders and hovered buttons (at least 3:1).
- **Margin rule** `#a9b6ea` is the exercise book's blue margin line, drawn twice along the side rail.
- **Accent (ink blue)** `#2347d5` is for every action, the current page and links. White text on it is 6.9:1. `accent-soft` is used for selection and pressed rows.
- **Exam red** `#d7263d` (soft `#fbe4e7`; text on the soft tint `#ae1a30`, 5.6:1) is only for CT, mid and final: exam-window tiles, and later the exam badges. Never use it for errors or decoration.
- **Danger** `#b3261e` is for destructive actions and errors. It is deliberately a different red from the exam red.
- **Blackboard:**
  - board `#141b19` and chalk `#e8ece4`;
  - blue chalk `#9db2ff` is the accent, with dark text `#0e1530` on it;
  - red chalk `#ff8a95` is for exams;
  - the blackboard margin rule is `#4f639f`.
- **Course and category colours** are chosen by the user (`src/engine/colors.ts`). They appear as a 10px square beside the course name and as the item's icon tile. Each mark carries an inset `line-strong` edge (`.swatch-edge`), so a dark colour still shows on the blackboard. New courses take the **eight Khata course tints** first: Ink blue `#4a5f93`, Moss `#55703f`, Ochre `#8a6a1f`, Brick `#8f4a3d`, Plum `#76497c`, Sea `#2f6f73`, Rose `#9a4d68` and Bark `#6b5a3c`. They are muted inks with readable chip text (5:1 or better, including the lighter shade a linked lab uses). The brighter palette stays under "More colours".
- **Event-type and category defaults** (`src/engine/eventTypes.ts`, `src/db/repo.ts`): Class slate `#64748b`, CT `#dc2626`, Assignment `#2563eb`, Presentation `#9333ea`, Project update `#0891b2`, Mid `#ea580c`, Final `#be123c`, Lab task `#16a34a`, Lab exam `#a16207`, Task `#4f46e5`, Custom `#db2777`; categories Study `#0d9488`, Club `#7c3aed`, TA / Job `#78716c`, Personal `#d97706`. Students can change them; no two items share a colour. Their icons are drawn as line icons in the tile's text colour (`src/ui/glyph.tsx`), never as emoji, so they look the same on every phone.

## Typography

One face, **Hind Siliguri**, self-hosted from `@fontsource/hind-siliguri` at 400, 600 and 700. It covers Bangla and Latin with matching proportions, so রুটিন and English sit on one baseline. The ramp is fluid (`--step--1` to `--step-2`):

- display: h1, 700, -0.015em, balanced;
- heading: h2, 700;
- body: 1.55 line height;
- small and label: label weight 600, in muted ink.

Times, dates and counts use tabular numerals (`time`, `.num`). No other face, and no monospace.

## Layout

- **Top bar.** It is on every screen size, 56px plus the safe area, sticky, on paper with a hairline below. It holds রুটিন and "unofficial" on the left, and search and the theme menu on the right. On tablet and up, search is a field-shaped button.
- **Side rail.**
  - Tablet shows icons only, 5.5rem wide; desktop shows labels, 15rem wide.
  - The rail ends in the double margin rule (1px, a 3px gap, 1px, in `margin-rule`).
  - The current page is ink-blue bold text plus a 3px ink tick in the margin. It is never a tinted pill.
- **Phone.** The phone uses the top bar plus five bottom tabs (Today, Calendar, Courses, Tasks, More).
- **Content.** Content sits in `main`, which is capped at 72rem on very wide screens. Sections are `.card`: a hairline above and vertical padding, with no box. Grids and wide tables (`role=grid` or `region`) keep a full hairline frame on raised paper so their columns have edges.
- **Scrolling.** The `html` scroll padding clears the sticky bar, so anything scrolled into view isn't hidden under it.
- **Sizing.** Layout works from 320px to 2560px+ with no horizontal page scroll, and tap targets are 44px or more.

## Elevation & Depth

The book is flat: rules separate things, not shadows. Only overlays rise. Dialogs (bottom sheets on phones) and the theme menu use a single soft `--shadow` on paper. On the blackboard, where shadows die, they use a hairline border instead. An overlay never has both a border and a shadow.

## Shapes

- Corners are small: 6px (`--radius`) for buttons, fields, tiles and menus, 2px for colour marks, and 12px for dialogs (14px top corners for phone sheets). Also used: 3px for the scrollbar thumb, 0.875rem (14px) for phone-sheet tops, and 999px for dots, step markers and the round add button.
- No pills except the round add button, which is redesigned in the feed step.
- Focus is a 2px ink-blue outline with a 2px offset. Fields show it flush (offset 0) and turn their border ink-blue.

## Components

- **Buttons (`.btn`).**
  - Raised paper, a hairline edge that strengthens on hover, label weight, 44px tall. When pressed, the button moves down 1px in 120ms.
  - `.btn-primary` is ink-blue. `.btn-ghost` has no edge. `.btn-danger` uses danger-red text.
- **Fields (`.input`).** They have a `line-strong` border, at least 16px text (so iOS doesn't zoom), a muted placeholder, and a danger border when `aria-invalid`.
- **Ruled section (`.card` + `.pad`).** A hairline above with vertical padding. Inside dialogs and framed grids it keeps its padding all round.
- **Item row (`ItemRow`).**
  - A ruled line holds a 36px icon tile, a bold title, and a muted subtitle led by the course's 10px colour mark.
  - The hover wash bleeds 0.5rem past the text column like a highlighter (only on devices that hover).
  - Done shows an ink-blue check with "Done". A task's tick is drawn (`.draw-in`, 360ms, the reward's stroke) only in the moment it is ticked; earlier ticks sit still.
  - Official calendar items use paper-wash tiles with ink line icons. Exam windows are the only red tiles.
- **Theme menu.**
  - It is a menu button in the top bar with three `menuitemradio` options: Paper, Blackboard, Same as device.
  - Arrow, Home and End keys move between them, Escape closes the menu, and focus returns to the button.
  - The choice is stored in `localStorage` (`routine-theme`), shared with Settings, and painted before first paint by `index.html`. It also updates the `theme-color` meta.
- **First-run steps (`Onboarding`).**
  - Three steps (About you, Your programme, Your term at a glance), each a ruled section under a step heading.
  - The heading takes focus on each step change.
  - Step dots fill ink-blue, and the current one stretches to a short bar.
  - Steps enter with a 240ms slide from the right.
  - Back keeps what was typed, and nothing is saved until "Start my term".
- **Term at a glance (`.glance`).** A two-column ledger: muted labels and plain values. The mid-term and final rows are labelled in exam-text red.
- **Next up.**
  - Directly under the greeting comes an ink `.h2` "Next up" (or "Next class"), with a small muted date line under it.
  - Below that is one item row whose title may wrap instead of truncating.
  - When there's no class to come, the first deadline moves up here and leaves Due soon.
- **Curriculum line.** A programme with one published batch shows it read-only ("Curriculum: …, the only one published"). A student who started before that batch began gets a warning note on the suggestions: in setup, and on Today until their first course is added.
- **Term plan.** Suggested courses are ruled lines in three parts: the code in a fixed tabular column, the title, and a ghost ink-blue "Add".
- **Toast (`.toast`).**
  - A slip of ink on paper, inverted: ink background and paper text, with the overlay shadow.
  - It shows for at least 6s (about 70ms a character), or 10s with an action. It pauses while hovered or focused, and closes on Escape.
  - It leaves with a 160ms fade, and on phones it sits above the tab bar and the round add button.
  - On the blackboard it uses a `line-strong` hairline instead of a shadow.
  - **Reward** toasts lead with an ink tick drawn in 420ms, in semibold, and say how early the work was finished, plus the on-time streak from three onwards. The voice is a warm senior, with no emoji.
- **Chips (`.chip`).**
  - Small ruled tabs for quick choices: UIU's day pairs (Sat + Tue, Sun + Wed, Mon + Thu) and the usual slots.
  - Theory classes use 80 minutes from 8:30; labs take two slots back to back.
  - The chosen chip is inked: accent-soft fill with an accent edge and text.
  - Chips are at least 44 × 44px, like every tap target. The day buttons and time fields stay for anything else.
- **Curriculum search.** A search field over the student's curriculum, matching code (with or without the space) or title words. It shows up to six results as ruled lines (code, title, theory/lab and credits) and announces the count.
- **Task timing ("When").** A chip group (Deadline / Time period / From – to). Its fields change with the choice: due date and an optional "by" time; a day with from and to times; or a first and last day. Period tasks sit in the agenda at their time.
- **Repeats (tasks).** A "Repeats" select inside "When", under the timing fields: Doesn’t repeat / Every day / Every week, on chosen days / Every weekday (Sun–Thu, Bangladesh's working week, said in the label so nobody guesses).
  - Hidden for From – to tasks, which already cover many days.
  - Choosing a repeat renames the date field "First day". "Every week" adds the seven-day button row ("Repeat on", the same control as event repeats), starting on the first day's weekday.
  - "Until" defaults to the end of the trimester from the official calendar, with a muted "The end of the trimester." under it while it's unchanged.
  - Each day is its own item: Today, Calendar and Missed show one row per day, and ticking marks that day only. The Tasks view shows every missed day, the last week's ticked days and the next open day, never the whole trimester; each row's meta line adds "Every day" (or the days), and the tick's accessible name includes the date.
  - The details panel's button reads "Mark done for this day" and shows "Every day until 31 Jan" under it. Edit and Delete on a repeating task ask "This task only / This and following tasks / All tasks in this series", the same dialog classes and events use.
- **Missed.** Tasks and hand-ins (assignments, presentations, project updates, lab reports, not CTs or exams) whose time has passed undone.
  - On Today they sit under "Missed (n)", with gentle copy.
  - Each row has a ghost ink-blue tick ("Mark done") and a muted cross ("Let it go"). A let-go item stays gone.
  - The Tasks view groups Missed / To do / Done with counts, as ruled lines with a colour mark. High priority is a lucide alert mark in danger red.
- **Carry-over ("Move unfinished tasks to the next day").** A switch in its own Settings fold, "Unfinished tasks" (summary "Moved to the next day." or "Shown in Missed."), right after Reminders. Off by default; synced like other settings.
  - When on, a task whose day passed without a tick moves to today instead of Missed. It runs when the app opens and when the date changes (midnight with the app open), offline, in `src/engine/carryOver.ts`.
  - Deadlines keep their "by" time, periods keep their hours, spans keep their length (the first day shifts with the last). Weekends aren't skipped: a student's own work isn't tied to class days, so Thursday's task lands on the Friday weekend if that's when the app opens.
  - Only the student's own one-off tasks move. Repeating tasks (each day is ticked on its own), CTs, exams, hand-ins and official dates never do, and the task form hides the per-task choice for a repeating task. A task let go from Missed stays let go. Nothing moves after the trimester's last day (the end of finals).
  - Turning it on moves yesterday's leftovers straight away; anything older stays in Missed to tick or let go.
  - Each task can override it under "If it's not done by then" in the task form (your setting / move it / show it in Missed).
  - Each move is kept on the task (the last ten), and its `updatedAt` changes so sync carries it. Task details say "Moved from yesterday", "Moved from Tue" or "Moved from 20 Oct", plus the first due date after several moves.
  - On Today, a quiet muted line with a lucide corner arrow sits above "Also today": "2 tasks moved from yesterday" (or "from Thu", or "moved to today" when they came from different days).
- **End-of-term check-in.**
  - After the final exam window, a ruled section asks "How did <term> go?". It offers "I passed everything" or "Enter my grades".
  - The grades dialog has a Course · Credits · Grade header, the course title muted under each code, and a live term GPA ("so far" while partial).
  - The review dialog has the congratulations line with a drawn ink-blue tick (only when every course is graded and none is F), and a two-column ledger that shows only non-zero counts. It ends with a primary "Done".
  - Afterwards a "<term> is done" line stays on Today.
- **Calendar.**
  - Three views (Week, Month, Term), with Filter and Export beside the switcher. Old Day and Agenda links open Week.
  - Export is a sheet over the Calendar page; there is no Export item in the main menu.
- **Routine sheet (Week on tablet and desktop).**
  - A ruled table like the printed UIU routine: the week's dates across (Friday only when something is on it), the usual slots down with start and end times, and each class inked into its slot.
  - Each class shows its course-colour mark, code, section and room ("Online (makeup)" on makeup days); a lab spans two rows.
  - Today's column header is ink-blue with an underline rule. A day without classes by the calendar is a grey column naming the holiday or exam window.
  - The week's other items follow in "Also this week". The PDF export draws the same sheet.
- **Profile page (`#/profile`).**
  - Split from Settings, which keeps app preferences and links here with a ruled row.
  - "Your degree" is a ledger: CGPA, credits earned of the programme's total with credits to go, and the minimum CGPA to graduate where the programme states one.
  - A thin ink-blue progress bar sits on a hairline track. A small form records the credits and CGPA from before রুটিন.
- **Developer page (`#/developer`).**
  - "Made by Mahadi": portfolio and email links, social links as chips, and "Buy me a coffee".
  - The mobile-banking number and both bank accounts are shown as ledgers, with copy buttons on numbers.
  - An anti-scam note says support is voluntary. It is linked from the sidebar footer, the phone's More sheet and Settings › About.
- **Staff console Templates tab.**
  - Subject staff (and the super admin) see the section templates students share in their subjects, as ruled rows: code, section, title, the sessions in muted small text, and a Verified (ink-blue badge) or Reported n× (danger flag) line.
  - Reported templates come first, then unverified ones. Each row has Verify (primary) or Unverify, and a delete icon button that confirms first.
  - Verification lives only here; the student app shows the badge but has no verify control.
- **Feedback and bug reports.**
  - A Feedback button in the top bar on every page (icon only on phones). A red dot means the team replied; a one-time note says so on the next open.
  - The form: Something's wrong or An idea or comment; the message (10 to 2,000 characters, with a counter); an optional screenshot (PNG, JPEG or WebP, up to 2 MB, redrawn on the device); and "What we'll send with it", open, listing every detail before Send. Signed out, it asks to sign in.
  - My reports (`#/reports`, from Settings and More): status chip, type, date, "New reply" until opened; the message, screenshot, details sent, and the team's replies.
  - Staff console › Reports (admins and the super admin): filters for type, status, programme and batch; status chips New, In progress, Resolved, Closed; reply box. The report being worked on stays in view when its status changes.
  - All text is shown as plain text. The database enforces who sees and changes what, lengths, 5 reports an hour and 20 a day, and screenshot type and size.
- **Staff console Calendars tab.**
  - A draft is editable by its author and by the calendar's admins; anyone else sees it read-only with "Another staff member's draft. Only they or an admin of this calendar can change it."
  - Unsaved draft edits ask before switching to another version, and a reload warns first.
  - The version list and the Team list refresh when the tab comes back into view, so other staff members' drafts and decisions show up.
  - Errors are in plain words ("You don't have permission to do that…", "Something went wrong on the server. Nothing was lost on this screen…"); the workflow's own messages are kept. A delete the rules refuse is reported as refused, never as done.
- **Navigation.** Today, Calendar, Courses, Tasks, Marks, Calculator, Settings. On phones the bottom bar is Today, Calendar, Courses, Marks and More; More holds Tasks, Calculator, Settings, My reports, Privacy and Made by Mahadi.
- **Add buttons.** One per screen: Courses and Tasks have their own labelled Add button, so the round + is hidden there; everywhere else the round + opens the quick-add chooser.
- **Today.** The next class, then today's classes and Missed on the left and Attendance and Due soon on the right (one column on phones, in that order). Before any course is added, the curriculum's suggestions lead; afterwards they sit below as "More from your Nth trimester" with Hide, remembered for that term.
- **Courses list and course page.** On a course card, the code and title together are the link to the course page (at least 44px tall); Edit and + Assessment stay on the card, Delete course is on the course page. The course page lists the last two and the next three classes, with "Show all N classes".
- **Settings.** Profile, Account, My reports, Appearance and Your data are open. Layers, Reminders, Event types, Categories and Install the app are folded to their title and a one-line summary, opened with one tap (remembered for the visit).
- **Toasts.** One at a time: a new message replaces the last, except one that still offers Undo. Item titles in lists wrap to two lines before they're cut.
- **Updates.** A new version installs itself at a safe moment: right after opening, on the next page change, or when the student leaves the app, but never while a form is open, a field is being typed in, or the calculator is showing. Then a short "Updated to the latest version" note shows. Installed apps check every hour.
- **Calculator (`#/calculator`).**
  - Three tabs: GPA (one term), CGPA (overall), and Tuition fees. GPA and CGPA share this term's course rows, and each tab states its rule.
  - CGPA: the record so far (from Profile), retake ticks with the earlier grade, the new CGPA, and the GPA a target needs. Retake handling isn't published by UIU, and the tab says so.
  - Tuition fees: three kinds of credits (courses; thesis, project or internship with no waiver; retakes or repeats with no waiver, at half or full fee, since UIU's pages differ), waiver chips with the rules to keep a waiver, a first-term toggle, and a "My batch pays a different rate" disclosure for older batches.
- **Marks (`#/marks` and the course page).**
  - A main feature. The overview lists each course with marks secured of marks given so far, the grade it's heading for, what the target needs, and a thin bar of how much has been marked.
  - On the course page the student sets the rules from the course outline. Parts come from chips (Class tests, Assignments, Presentations, Project updates, Assessments, Class performance, Mid-term, Final exam, Attendance, Something else).
  - Each part has its marks; groups count the best N; attendance is in proportion or by bands, from the classes marked in রুটিন or entered by hand. The department's published split, where there is one, is only a starting point.
  - Marks are entered as "got out of N". A ruled ledger shows marks secured, the grade at this pace, and marks still to come. A target grade gives one plain sentence on what it needs, and "What every grade needs" sits in a disclosure.
- **Degree requirements by batch.** Profile's degree section uses the batch's own curriculum figures where published (BSCSE: 141, 138, 137, 137, 138 by period, with a source link). Otherwise it labels the programme's current figure as possibly different, and the student can set their own.
- **Install the app (Settings).** A one-tap button when the browser offers it, Share › Add to Home Screen steps on iPhone and iPad, browser-menu steps elsewhere, and "Installed" when it already is.
- **Dialog (`dialog.sheet`).** Centred on larger screens (`margin: auto`, since the CSS reset zeroes it). On paper it rises 0.75rem and fades in over 220ms. On phones it slides up from the bottom.
  - Back (browser or phone) closes the dialog, not the page under it. In add and edit forms, once something is typed, Escape, a tap outside, the close button and Back ask "Discard what you typed?", and a reload warns first. A form's own Cancel and Save never ask.
  - Saving is idempotent: a new item's id is fixed when the form opens, and a double click saves once.
- **Shared devices.** The data on a device belongs to the account that last synced it, and keeps that owner after "Sign out, keep data". A different account signing in there is never synced into: it sees "This device has another student's data" with "Remove their data and load mine" or "Sign out and leave it as it is". Data made before ever signing in joins the first account.
- **Signed out with a routine on the device.** The app opens straight to it (no sign-in wall). If the sign-in ran out rather than being signed out, a toast and a note in Settings say so.
- **Motion.** Use `--ease-out` (cubic-bezier(0.22, 1, 0.36, 1)) and 120–280ms, for state changes only. Progress bars ink in over 280ms. Reduced motion stops every movement and animation but keeps short (120ms) fades and colour changes.

## Do's and Don'ts

- **Do** separate sections with hairline rules. **Don't** box content in shadowed or rounded cards.
- **Do** use ink-blue for every action and the current place. **Don't** add a second accent.
- **Do** keep red for exams (CT, mid, final). **Don't** use exam red for errors, warnings or emphasis.
- **Do** draw icons from lucide at a 2px stroke, paired with visible or accessible text. **Don't** use emoji or Unicode glyphs as icons in the app's own UI.
- **Do** theme the browser's own parts (selection, caret, accent-color, focus ring) from the palette.
- **Do** give every coloured mark an edge (`.swatch-edge`) so it reads on both paper and the blackboard.
- **Don't** use thick coloured side stripes on rows or callouts, gradients, glass, or uppercase tracked eyebrow labels. Uppercase does nothing for Bangla.
