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
