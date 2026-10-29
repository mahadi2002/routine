# রুটিন (Routine)

Unofficial trimester planner for university students (starting with UIU). **Read `PLAN.md` first.** It is the agreed spec and the phase order.

## Rules
- Work in phase order. Don't start a later phase's features early.
- The schedule engine must stay a pure, well-tested module (`src/engine/`) with no UI or storage imports.
- Store rules, not lists of dates. Key student data by `(courseId, date)`.
- Time zone is Asia/Dhaka only. Store dates as `YYYY-MM-DD` strings, not `Date` objects.
- Never use UIU's logo or branding. The app is unofficial.
- Escape all user text. Never put user input into `innerHTML`, and only allow `http(s):` links.
- Accessibility: use real buttons, make everything keyboard reachable, keep focus inside dialogs, never rely on colour alone.
- It's a website for now (mobile apps come in Phase 6). Keep `src/engine/` and the data layer free of DOM and React imports so the apps can reuse them.
- Responsive from 320px to 2560px+: no horizontal page scroll, fluid layouts, tap targets ≥ 44px. Follow "Responsive design" in `PLAN.md`.
- Before saying a phase is done, run `npm run test` and `npm run build`, and check its "Done when" criteria in `PLAN.md`.

## Skills in this repo (`.claude/skills/`)
- `vercel-react-best-practices` and `web-design-guidelines`: React code and UI/accessibility
- `impeccable`: design quality and polish
- `vitest` and `webapp-testing`: unit and end-to-end tests
- `supabase` and `supabase-postgres-best-practices`: Phase 2 onwards
- `cloudflare` and `wrangler`: deployment
