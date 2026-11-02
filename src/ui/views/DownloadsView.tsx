import { Glyph } from '../glyph';
import { CalendarArrowDown, Check, List, type LucideIcon, Moon, SlidersHorizontal, Smartphone, Sun, Table, X } from 'lucide-react';
import { Icon } from '../icons';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { newId, nowIso } from '../../db/repo';
import { applyFilter, buildAgenda, type ExportFilter } from '../../engine/agenda';
import { addDays, endOfMonth, formatDate, startOfMonth, startOfWeek, WEEKDAY_SHORT, weekdayOf, formatTime } from '../../engine/dates';
import { assessmentLabel } from '../../engine/eventTypes';
import { calendarEnd } from '../../engine/schedule';
import type { CourseKind, EventTypeId, Weekday } from '../../engine/types';
import { buildCsv } from '../../export/csv';
import { buildIcs } from '../../export/ics';
import { canvasToBlob, DARK, dayLabel, drawAgendaPages, drawGrid, drawSheet, LIGHT, timeLabel, WALLPAPER_SIZES, type Block, type LegendEntry } from '../../export/render';
import { Field, Toggle, useToast } from '../components';
import { useData, type AppData } from '../data';
import { downloadBlob } from '../download';
import { courseColor, styleOf } from '../items';
import { ViewHeader } from './shared';
import { useReminders } from '../reminders';
import { routineSheet } from '../../engine/routineSheet';

type RangePreset = 'week' | 'month' | 'trimester' | 'custom';
type Format = 'routine' | 'wallpaper' | 'ics' | 'list';

/** Pick the format first; only that format's options show. */
const FORMATS: readonly { id: Format; icon: LucideIcon; title: string; text: string }[] = [
  { id: 'routine', icon: Table, title: 'Routine sheet (PDF)', text: 'Your classes laid out like the UIU routine, for printing or sharing.' },
  { id: 'wallpaper', icon: Smartphone, title: 'Phone wallpaper (PNG)', text: 'Lock-screen routine with space left for the clock.' },
  { id: 'ics', icon: CalendarArrowDown, title: 'Calendar file (.ics)', text: 'Import into Google or Apple Calendar.' },
  { id: 'list', icon: List, title: 'List (CSV or PDF)', text: 'A list of dates, e.g. all my CTs this month.' },
];

function defaultFilter(data: AppData): ExportFilter {
  return {
    from: data.calendar.classesStart,
    to: lastDate(data),
    courseIds: [],
    typeIds: [],
    courseKinds: [],
    includeOfficial: true,
    includeCompleted: true,
    showRoom: true,
    showTeacher: false,
  };
}

function lastDate(data: AppData) {
  return calendarEnd(data.calendar);
}

const FOOTER = 'রুটিন · unofficial planner · not affiliated with any university';

/** The Export page; `asSheet` runs it inside the Calendar's Export sheet, without the page heading. */
export default function DownloadsView({ asSheet = false }: { asSheet?: boolean }) {
  const data = useData();
  const reminders = useReminders();
  const toast = useToast();
  const [f, setF] = useState<ExportFilter>(() => defaultFilter(data));
  const [range, setRange] = useState<RangePreset>('trimester');
  const [size, setSize] = useState<string>(WALLPAPER_SIZES[0].id);
  const [dark, setDark] = useState(true);
  const [wallScope, setWallScope] = useState<'week' | 'routine'>('routine');
  const [presetName, setPresetName] = useState('');
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState<Format>('routine');
  const presets = usePresets(data);

  const all = buildAgenda(
    { calendar: data.calendar, courses: data.courses, occurrences: data.schedule.occurrences, assessments: data.assessments, events: data.events, tasks: data.tasks, taskLogs: data.taskLogs },
    f.from,
    f.to,
  );
  const items = applyFilter(all, f, data.courses);
  const courses = data.courses.filter((c) => (!f.courseIds.length || f.courseIds.includes(c.id)) && (!f.courseKinds.length || f.courseKinds.includes(c.kind)));
  const label = `${data.trimesterName} · ${formatDate(f.from)} – ${formatDate(f.to, { year: true })}`;

  function setRangePreset(r: RangePreset) {
    setRange(r);
    if (r === 'week') {
      const s = startOfWeek(data.today);
      setF({ ...f, from: s, to: addDays(s, 6) });
    } else if (r === 'month') setF({ ...f, from: startOfMonth(data.today), to: endOfMonth(data.today) });
    else if (r === 'trimester') setF({ ...f, from: data.calendar.classesStart, to: lastDate(data) });
  }
  const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  function legend(withTypes = true): LegendEntry[] {
    const types = new Set(!withTypes ? [] : items.filter((i) => i.kind === 'assessment' || i.kind === 'task' || i.kind === 'event').map((i) => i.typeId));
    return [
      ...courses.map((c) => ({ color: courseColor(c, data), icon: c.kind === 'lab' ? '🧪' : '📘', label: c.code })),
      ...data.types.filter((t) => types.has(t.id)).map((t) => ({ color: t.color, icon: t.icon, label: t.label })),
    ];
  }

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      toast(`${name} downloaded`);
    } catch (e) {
      toast(`Could not create ${name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const routineBlocks = (): Block[] =>
    courses.flatMap((c) =>
      c.sessions.flatMap((s) =>
        s.days.map((d) => ({
          day: d,
          start: s.start,
          end: s.end,
          color: courseColor(c, data),
          icon: c.kind === 'lab' ? '🧪' : '📘',
          title: c.code,
          sub: [f.showRoom && s.room, f.showTeacher && c.teacher, `${formatTime(s.start)}–${formatTime(s.end)}`].filter(Boolean).join(' · '),
        })),
      ),
    );

  const weekBlocks = () => {
    const s = startOfWeek(data.today);
    const week = applyFilter(
      buildAgenda({ calendar: data.calendar, courses: data.courses, occurrences: data.schedule.occurrences, assessments: data.assessments, events: data.events, tasks: data.tasks, taskLogs: data.taskLogs }, s, addDays(s, 6)),
      { ...f, from: s, to: addDays(s, 6) },
      data.courses,
    );
    const blocks: Block[] = week
      .filter((i) => i.start)
      .map((i) => {
        const st = styleOf(i, data);
        const end = i.end ?? `${String(Math.min(23, Number(i.start!.slice(0, 2)) + 1)).padStart(2, '0')}${i.start!.slice(2)}`;
        return { day: weekdayOf(i.date), start: i.start!, end, color: st.print.color, icon: st.print.icon, title: i.kind === 'class' ? (data.courseById.get(i.courseId!)?.code ?? st.title) : st.title, sub: [f.showRoom && i.room, timeLabel(i)].filter(Boolean).join(' · ') };
      });
    const days = Array.from({ length: 7 }, (_, k) => addDays(s, k))
      .filter((d) => weekdayOf(d) !== 'FRI' || week.some((i) => i.date === d))
      .map((d) => {
        const allDay = week.filter((i) => i.date === d && !i.start);
        return { day: weekdayOf(d) as Weekday, label: dayLabel(d), note: allDay.map((i) => styleOf(i, data).icon + ' ' + styleOf(i, data).title).join(', ') || undefined };
      });
    return { blocks, days, label: `Week of ${formatDate(s, { year: true })}` };
  };

  const dated = format === 'ics' || format === 'list';
  const filtersOn = f.courseIds.length + f.courseKinds.length + (dated ? f.typeIds.length : 0);
  const current = FORMATS.find((x) => x.id === format)!;

  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      {asSheet ? (
        <p className="small muted">Files are made on your device; nothing is uploaded.</p>
      ) : (
        <ViewHeader title="Export" sub="Files are made on your device; nothing is uploaded." />
      )}

      <section aria-labelledby="fmt-h" className="min-w-0">
        <h2 id="fmt-h" className="h2 mb-2">
          What do you want to export?
        </h2>
        <div role="group" aria-labelledby="fmt-h" className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
          {FORMATS.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={format === x.id}
              onClick={() => setFormat(x.id)}
              className={`card flex min-h-[var(--tap)] min-w-0 items-start gap-3 p-3 text-left hover:bg-[var(--surface-2)] ${format === x.id ? 'ring-2 ring-[var(--accent)]' : ''}`}
            >
              <Icon icon={x.icon} size={22} className="mt-0.5 text-[var(--accent)]" />
              <span className="min-w-0">
                <span className="block font-semibold">{x.title}</span>
                <span className="small muted block">{x.text}</span>
              </span>
              {format === x.id && <Icon icon={Check} className="ml-auto" />}
            </button>
          ))}
        </div>
      </section>

      <section className="card flex min-w-0 flex-col gap-3 pt-[var(--space)]" aria-labelledby="opt-h">
        <h2 id="opt-h" className="sr-only">
          {current.title}
        </h2>
        {format === 'wallpaper' && (
          <>
            <Field label="Phone size">
              {(id) => (
                <select id={id} className="input" value={size} onChange={(e) => setSize(e.target.value)}>
                  {WALLPAPER_SIZES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={wallScope === 'routine'} className={`btn ${wallScope === 'routine' ? 'btn-primary' : ''}`} onClick={() => setWallScope('routine')}>
                Full routine
              </button>
              <button type="button" aria-pressed={wallScope === 'week'} className={`btn ${wallScope === 'week' ? 'btn-primary' : ''}`} onClick={() => setWallScope('week')}>
                This week
              </button>
              <button type="button" aria-pressed={!dark} className={`btn ${!dark ? 'btn-primary' : ''}`} onClick={() => setDark(false)}>
                <Icon icon={Sun} /> Light
              </button>
              <button type="button" aria-pressed={dark} className={`btn ${dark ? 'btn-primary' : ''}`} onClick={() => setDark(true)}>
                <Icon icon={Moon} /> Dark
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary w-full sm:w-auto"
              disabled={busy || (wallScope === 'routine' && !courses.length)}
              onClick={() =>
                run('wallpaper', async () => {
                  const s = WALLPAPER_SIZES.find((x) => x.id === size) ?? WALLPAPER_SIZES[0];
                  const c = document.createElement('canvas');
                  const week = wallScope === 'week' ? weekBlocks() : null;
                  drawGrid(c, {
                    width: s.w,
                    height: s.h,
                    theme: dark ? DARK : LIGHT,
                    title: week ? week.label : 'My routine',
                    subtitle: data.trimesterName,
                    blocks: week ? week.blocks : routineBlocks(),
                    days: week?.days,
                    legend: legend(!!week),
                    topInset: Math.round(s.h * 0.27),
                    footer: 'রুটিন · unofficial',
                  });
                  downloadBlob(await canvasToBlob(c), `routine-wallpaper-${s.id}-${dark ? 'dark' : 'light'}.png`);
                })
              }
            >
              Download PNG
            </button>
          </>
        )}
        {dated && (
          <fieldset className="min-w-0">
            <legend className="label">Date range</legend>
            <div className="flex flex-wrap gap-1.5">
              {(['week', 'month', 'trimester', 'custom'] as const).map((r) => (
                <button key={r} type="button" aria-pressed={range === r} className={`btn ${range === r ? 'btn-primary' : ''}`} onClick={() => setRangePreset(r)}>
                  {{ week: 'This week', month: 'This month', trimester: 'Whole trimester', custom: 'Custom' }[r]}
                </button>
              ))}
            </div>
            {range === 'custom' && (
              <div className="mt-2 grid grid-cols-2 gap-3">
                <Field label="From">{(id) => <input id={id} type="date" className="input" value={f.from} onChange={(e) => e.target.value && setF({ ...f, from: e.target.value })} />}</Field>
                <Field label="To">{(id) => <input id={id} type="date" className="input" value={f.to} onChange={(e) => e.target.value && setF({ ...f, to: e.target.value })} />}</Field>
              </div>
            )}
          </fieldset>
        )}
        {format !== 'ics' && (
          <div className="grid gap-x-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
            <Toggle checked={f.showRoom} onChange={(v) => setF({ ...f, showRoom: v })} label="Show room" />
            <Toggle checked={f.showTeacher} onChange={(v) => setF({ ...f, showTeacher: v })} label="Show teacher" />
          </div>
        )}
        {dated && (
          <p className="small font-semibold" aria-live="polite">
            {items.length} {items.length === 1 ? 'item' : 'items'} · {label}
          </p>
        )}
        {format === 'ics' && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                run('.ics file', async () => {
                  const ics = buildIcs({ calendar: data.calendar, courses: data.courses, types: data.types, items, showRoom: f.showRoom, showTeacher: f.showTeacher, calName: `রুটিন ${data.trimesterName}`, reminders });
                  downloadBlob(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), `routine-${data.calendar.trimesterId}.ics`);
                })
              }
            >
              Download .ics
            </button>
        )}
        {format === 'list' && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-primary w-full sm:w-auto"
                disabled={busy}
                onClick={() =>
                  run('CSV', async () => {
                    const csv = buildCsv(items, { courses: data.courses, categories: data.categories, types: data.types, showRoom: f.showRoom, showTeacher: f.showTeacher });
                    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `routine-agenda-${f.from}-to-${f.to}.csv`);
                  })
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn btn-primary w-full sm:w-auto"
                disabled={busy}
                onClick={() =>
                  run('agenda PDF', async () => {
                    const rows = items.map((i) => {
                      const st = styleOf(i, data);
                      const c = i.courseId ? data.courseById.get(i.courseId) : undefined;
                      const title = i.kind === 'assessment' ? `${assessmentLabel(i.typeId, c?.kind ?? 'theory', data.types)}${c ? ` · ${c.code}` : ''}${i.title ? `: ${i.title}` : ''}` : st.title;
                      return { date: i.date, time: timeLabel(i), color: st.print.color, stripe: st.print.stripe, icon: st.print.icon, title, sub: [st.typeLabel, f.showRoom && i.room, f.showTeacher && c?.teacher].filter(Boolean).join(' · '), done: i.done };
                    });
                    const pages = drawAgendaPages(rows, { title: 'Agenda', subtitle: label, legend: legend(), footer: FOOTER });
                    await savePdf(pages, 'portrait', `routine-agenda-${f.from}-to-${f.to}.pdf`);
                  })
                }
              >
                Download PDF
              </button>
            </div>
        )}
        {format === 'routine' && (
            <button
              type="button"
              className="btn btn-primary w-full sm:w-auto"
              disabled={busy || !courses.length}
              onClick={() =>
                run('routine PDF', async () => {
                  const c = document.createElement('canvas');
                  drawSheet(c, {
                    width: 2339,
                    height: 1654,
                    theme: LIGHT,
                    title: 'Routine',
                    subtitle: `${data.trimesterName} · ${data.profile?.name ?? ''}`.replace(/ · $/, ''),
                    sheet: routineSheet(courses),
                    colors: new Map(courses.map((x) => [x.id, courseColor(x, data)])),
                    teachers: new Map(courses.map((x) => [x.id, x.teacher])),
                    showRoom: f.showRoom,
                    showTeacher: f.showTeacher,
                    footer: FOOTER,
                  });
                  await savePdf([c], 'landscape', `routine-weekly-${data.calendar.trimesterId}.pdf`);
                })
              }
            >
              Download PDF
            </button>
        )}

        <details className="min-w-0 rounded-lg border border-[var(--border)]">
          <summary className="flex min-h-[var(--tap)] cursor-pointer items-center gap-2 px-3 font-semibold">
            <Icon icon={SlidersHorizontal} /> Customise
            {filtersOn > 0 && <span className="small muted font-normal">· {filtersOn} on</span>}
          </summary>
          <div className="flex min-w-0 flex-col gap-3 border-t border-[var(--border)] p-3">
            <fieldset className="min-w-0">
              <legend className="label">
                Courses <span className="muted font-normal">· leave all off to include every course</span>
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {data.courses.map((c) => (
                  <button key={c.id} type="button" aria-pressed={f.courseIds.includes(c.id)} className={`btn max-w-full ${f.courseIds.includes(c.id) ? 'btn-primary' : ''}`} onClick={() => setF({ ...f, courseIds: toggleIn(f.courseIds, c.id) })}>
                    <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: courseColor(c, data) }} />
                    <span className="truncate-safe">{c.code}</span>
                  </button>
                ))}
                {!data.courses.length && <span className="small muted">No courses yet.</span>}
              </div>
            </fieldset>
            <fieldset className="min-w-0">
              <legend className="label">
                Theory or lab <span className="muted font-normal">· leave both off to include both</span>
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {(['theory', 'lab'] as CourseKind[]).map((k) => (
                  <button key={k} type="button" aria-pressed={f.courseKinds.includes(k)} className={`btn ${f.courseKinds.includes(k) ? 'btn-primary' : ''}`} onClick={() => setF({ ...f, courseKinds: toggleIn(f.courseKinds, k) })}>
                    {k === 'theory' ? 'Theory' : 'Lab'}
                  </button>
                ))}
              </div>
            </fieldset>
            {dated && (
              <>
                <fieldset className="min-w-0">
                  <legend className="label">
                    Types <span className="muted font-normal">· leave all off to include every type</span>
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {data.types.map((t) => (
                      <button key={t.id} type="button" aria-pressed={f.typeIds.includes(t.id)} className={`btn ${f.typeIds.includes(t.id) ? 'btn-primary' : ''}`} onClick={() => setF({ ...f, typeIds: toggleIn<EventTypeId>(f.typeIds, t.id) })}>
                        <Glyph icon={t.icon} /> {t.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="grid gap-x-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
                  <Toggle checked={f.includeOfficial} onChange={(v) => setF({ ...f, includeOfficial: v })} label="Include official calendar dates" />
                  <Toggle checked={f.includeCompleted} onChange={(v) => setF({ ...f, includeCompleted: v })} label="Include completed items" />
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Field label="Save these filters as a preset">{(id) => <input id={id} className="input" value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="All my CTs this month" />}</Field>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    disabled={!presetName.trim()}
                    onClick={async () => {
                      await data.db.presets.put({ id: newId(), name: presetName.trim(), filter: f, createdAt: nowIso(), updatedAt: nowIso() });
                      setPresetName('');
                      toast('Preset saved');
                    }}
                  >
                    Save preset
                  </button>
                </div>
                {presets.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Saved presets">
                    {presets.map((p) => (
                      <li key={p.id} className="flex">
                        <button
                          type="button"
                          className="btn rounded-r-none"
                          onClick={() => {
                            setF(p.filter);
                            setRange('custom');
                          }}
                        >
                          {p.name}
                        </button>
                        <button type="button" className="btn rounded-l-none border-l-0" aria-label={`Delete preset ${p.name}`} onClick={() => void data.db.presets.delete(p.id)}>
                          <Icon icon={X} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </details>
      </section>
      <p className="small muted">
        Week starts on {WEEKDAY_SHORT[weekdayOf(startOfWeek(data.today))]}. Exports include a colour legend; icons always show the type.
      </p>
    </div>
  );
}

async function savePdf(pages: HTMLCanvasElement[], orientation: 'portrait' | 'landscape', filename: string) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();
  pages.forEach((c, i) => {
    if (i) pdf.addPage('a4', orientation);
    const ratio = Math.min(w / c.width, h / c.height);
    pdf.addImage(c.toDataURL('image/png'), 'PNG', (w - c.width * ratio) / 2, (h - c.height * ratio) / 2, c.width * ratio, c.height * ratio);
  });
  downloadBlob(pdf.output('blob'), filename);
}

function usePresets(data: AppData) {
  return useLiveQuery(() => data.db.presets.orderBy('id').toArray(), [data.db]) ?? [];
}
