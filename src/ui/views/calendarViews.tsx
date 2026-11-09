import { Glyph } from '../glyph';
import { CalendarCheck, ChevronLeft, ChevronRight, Moon, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, addMonths, diffDays, eachDay, endOfMonth, formatDate, formatMonth, formatTime, startOfMonth, startOfWeek, MONTH_SHORT, WEEK, WEEKDAY_SHORT, weekdayOf } from '../../engine/dates';
import { groupByDate } from '../../engine/agenda';
import { calendarEnd, removalOn } from '../../engine/schedule';
import { classPlace } from '../../engine/today';
import { useActions } from '../actions';
import { Empty, useTabs } from '../components';
import { Icon } from '../icons';
import { useData } from '../data';
import { useLayout } from '../hooks';
import { courseColor, styleOf, tileStyle } from '../items';
import { DayList, Dot, GroupedList, useItems, ViewHeader } from './shared';
import type { AgendaItem } from '../../engine/agenda';
import { weekSheet } from '../../engine/routineSheet';
import type { ISODate } from '../../engine/types';

// ---------- Week ----------

function Pager({ label, onPrev, onNext, onToday }: { label: string; onPrev: () => void; onNext: () => void; onToday: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn" onClick={onPrev} aria-label="Previous">
        <Icon icon={ChevronLeft} />
      </button>
      <button type="button" className="btn" onClick={onToday}>
        Today
      </button>
      <button type="button" className="btn" onClick={onNext} aria-label="Next">
        <Icon icon={ChevronRight} />
      </button>
      <span className="small muted" aria-live="polite">
        {label}
      </span>
    </div>
  );
}

export function WeekView() {
  const data = useData();
  const layout = useLayout();
  const [anchor, setAnchor] = useState<ISODate>(data.today);
  // "Week" is always the routine week, Saturday first, as on the printed UIU routine.
  const start = startOfWeek(anchor);
  const allDays = eachDay(start, addDays(start, 6));
  const items = useItems(allDays[0]!, allDays.at(-1)!, true);
  const days = shownDays(allDays, items);
  const label = weekLabel(days);
  const pager = (
    <Pager
      label={label}
      onPrev={() => setAnchor(addDays(anchor, -7))}
      onNext={() => setAnchor(addDays(anchor, 7))}
      onToday={() => setAnchor(data.today)}
    />
  );

  if (layout === 'phone') return <PhoneWeek anchor={anchor} setAnchor={setAnchor} />;
  const others = items.filter((i) => i.kind !== 'class');
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Week">{pager}</ViewHeader>
      <RoutineSheet dates={allDays} items={items} />
      {others.length > 0 && (
        <section aria-labelledby="week-also-h" className="card pad min-w-0">
          <h2 id="week-also-h" className="h2 mb-2">
            Also this week
          </h2>
          <GroupedList items={others} />
        </section>
      )}
    </div>
  );
}

/**
 * The week laid out like a UIU routine sheet: dates across, the usual slots down, each class in its slot
 * in its course colour. A day with no classes by the calendar (holiday, exams) is marked down the column.
 */
function RoutineSheet({ dates, items }: { dates: ISODate[]; items: AgendaItem[] }) {
  const data = useData();
  const actions = useActions();
  const sheet = useMemo(() => weekSheet(dates, data.schedule.occurrences, data.courseById), [dates, data.schedule.occurrences, data.courseById]);
  if (!sheet.slots.length) {
    return <Empty icon={CalendarCheck} title="No classes this week">Holidays, exams or no courses yet. Anything else on this week is listed below.</Empty>;
  }
  // Cells covered by a two-slot class above them are skipped (the class spans down with rowSpan).
  const covered = new Set<string>();
  return (
    <div className="card print-full max-w-full overflow-x-auto" role="region" aria-label="Routine sheet" tabIndex={0}>
      <table className="routine-sheet w-full min-w-[40rem] border-collapse">
        <thead>
          <tr>
            <th scope="col" className="w-24">
              <span className="sr-only">Time</span>
            </th>
            {sheet.columns.map((d) => (
              <th key={d} scope="col" aria-current={d === data.today ? 'date' : undefined}>
                <span className="block">{WEEKDAY_SHORT[weekdayOf(d)]}</span>
                <span className="small num font-normal">{formatDate(d)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.slots.map((slot, si) => (
            <tr key={slot.start}>
              <th scope="row" className="small num font-semibold">
                {formatTime(slot.start)}
                <span className="block font-normal text-[var(--muted)]">{formatTime(slot.end)}</span>
              </th>
              {sheet.columns.map((d, ci) => {
                if (covered.has(`${ci}:${si}`)) return null;
                const off = removalOn(data.calendar, d);
                if (off && si === 0) {
                  return (
                    <td key={d} rowSpan={sheet.slots.length} className="is-off">
                      <span className="small">{off.title}</span>
                    </td>
                  );
                }
                if (off) return null;
                const cell = sheet.cells[ci]![si];
                if (!cell) return <td key={d} />;
                for (let k = 1; k < cell.rows; k++) covered.add(`${ci}:${si + k}`);
                const course = data.courseById.get(cell.courseId);
                // Makeup-day classes are held online, so the usual room doesn't apply.
                const place = cell.occurrence ? classPlace(cell.occurrence) : cell.room;
                const item = items.find((i) => i.kind === 'class' && i.occurrence?.key === cell.occurrence?.key && i.start === cell.start);
                return (
                  <td key={d} rowSpan={cell.rows}>
                    <button
                      type="button"
                      className="sheet-class"
                      onClick={() => item && actions.open(item)}
                    >
                      <span className="flex min-w-0 items-center gap-1 font-semibold">
                        <span aria-hidden="true" className="swatch-edge h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: course ? courseColor(course, data) : undefined }} />
                        <span className="num">{cell.code}</span>
                      </span>
                      <span className="small muted block">
                        {[cell.section && `Sec ${cell.section}`, place === 'Online' ? 'Online (makeup)' : place].filter(Boolean).join(' · ')}
                      </span>
                      {/* The visible text names the class; screen readers also hear when. */}
                      <span className="sr-only">
                        , {formatDate(d, { weekday: true })}, {formatTime(cell.start)} to {formatTime(cell.end)}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Friday is the weekend in Bangladesh: shown only when something is on it. */
function shownDays(week: ISODate[], items: readonly AgendaItem[]): ISODate[] {
  return week.filter((d) => weekdayOf(d) !== 'FRI' || items.some((i) => i.date === d));
}
const weekLabel = (days: ISODate[]) => `${formatDate(days[0]!)} – ${formatDate(days.at(-1)!, { year: true })}`;

/** Phone: a day strip (swipe or tap) plus the selected day's list. */
function PhoneWeek({ anchor, setAnchor }: { anchor: ISODate; setAnchor: (d: ISODate) => void }) {
  const data = useData();
  const start = startOfWeek(anchor);
  const days = eachDay(start, addDays(start, 6));
  const items = useItems(start, addDays(start, 6), true);
  const byDay = groupByDate(items);
  const [touchX, setTouchX] = useState<number | null>(null);
  const dayTabs = useTabs(days, anchor, setAnchor);
  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      onTouchStart={(e) => setTouchX(e.touches[0]!.clientX)}
      onTouchEnd={(e) => {
        if (touchX === null) return;
        const dx = e.changedTouches[0]!.clientX - touchX;
        if (Math.abs(dx) > 60) setAnchor(addDays(anchor, dx < 0 ? 1 : -1));
        setTouchX(null);
      }}
    >
      <ViewHeader title="Week" quietTitle sub={weekLabel(days)}>
        <button type="button" className="btn" aria-label="Previous week" onClick={() => setAnchor(addDays(anchor, -7))}>
          <Icon icon={ChevronLeft} />
        </button>
        <button type="button" className="btn" aria-label="Next week" onClick={() => setAnchor(addDays(anchor, 7))}>
          <Icon icon={ChevronRight} />
        </button>
      </ViewHeader>
      <div {...dayTabs.list} aria-label="Days of the week" className="grid grid-cols-7 gap-0.5">
        {days.map((d) => {
          const sel = d === anchor;
          const count = (byDay.get(d) ?? []).filter((i) => i.kind !== 'official').length;
          const off = removalOn(data.calendar, d);
          return (
            <button
              key={d}
              type="button"
              {...dayTabs.tab(d)}
              onClick={() => setAnchor(d)}
              className={`relative flex min-h-14 min-w-0 flex-col items-center justify-center overflow-hidden rounded-lg ${sel ? 'bg-[var(--accent)] text-[var(--accent-text)]' : d === data.today ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]'}`}
            >
              <span className="text-xs font-semibold uppercase">{WEEKDAY_SHORT[weekdayOf(d)]}</span>
              <span className="font-bold tabular-nums">{Number(d.slice(8))}</span>
              <span className="sr-only">
                {` ${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}, ${count} item${count === 1 ? '' : 's'}${off ? `, ${off.title}` : ''}`}
              </span>
              <span aria-hidden="true" className="flex h-3 items-center text-[0.6rem] leading-none">
                {off ? <Icon icon={Moon} size={12} /> : count ? '•'.repeat(Math.min(count, 3)) : ' '}
              </span>
            </button>
          );
        })}
      </div>
      <section {...dayTabs.panel} className="flex min-w-0 flex-col gap-[var(--space)] outline-none">
        <h2 className="h2">{formatDate(anchor, { weekday: true })}</h2>
        <DayList items={byDay.get(anchor) ?? []} />
      </section>
    </div>
  );
}

// ---------- Month ----------

export function MonthView() {
  const data = useData();
  const actions = useActions();
  const layout = useLayout();
  const [month, setMonth] = useState(startOfMonth(data.today));
  const gridStart = startOfWeek(month);
  const gridEnd = addDays(startOfWeek(endOfMonth(month)), 6);
  const days = eachDay(gridStart, gridEnd);
  const items = useItems(gridStart, gridEnd, true);
  const byDay = groupByDate(items);
  const chips = layout !== 'phone';
  const maxChips = layout === 'desktop' ? 4 : 3;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ViewHeader title={formatMonth(month)}>
        <Pager label="" onPrev={() => setMonth(addMonths(month, -1))} onNext={() => setMonth(addMonths(month, 1))} onToday={() => setMonth(startOfMonth(data.today))} />
      </ViewHeader>
      <div className="card min-w-0 overflow-hidden" role="grid" aria-label={formatMonth(month)}>
        <div role="row" className="grid grid-cols-7 border-b border-[var(--border)]">
          {WEEK.map((w) => (
            <div key={w} role="columnheader" className="small muted truncate-safe px-1 py-1 text-center font-semibold">
              {WEEKDAY_SHORT[w]}
            </div>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, r) => (
          <div key={r} role="row" className="grid grid-cols-7">
            {days.slice(r * 7, r * 7 + 7).map((d) => {
              const list = byDay.get(d) ?? [];
              const inMonth = d.slice(0, 7) === month.slice(0, 7);
              const off = removalOn(data.calendar, d);
              return (
                <div key={d} role="gridcell" className={`min-w-0 border-b border-l border-[var(--border)] first:border-l-0 ${inMonth ? '' : 'bg-[var(--bg)]'}`}>
                  <button
                    type="button"
                    onClick={() => actions.show({ kind: 'day', date: d })}
                    className={`relative flex h-full min-h-14 w-full min-w-0 flex-col items-stretch gap-0.5 overflow-hidden p-1 text-left hover:bg-[var(--surface-2)] ${chips ? 'min-h-24' : ''} ${off ? 'bg-[var(--surface-2)]' : ''}`}
                  >
                    <span
                      className={`small self-center tabular-nums sm:self-start ${d === data.today ? 'grid h-6 w-6 place-items-center rounded-full bg-[var(--accent)] font-bold text-[var(--accent-text)]' : inMonth ? 'font-semibold' : 'muted'}`}
                    >
                      <span className="sr-only">{WEEKDAY_SHORT[weekdayOf(d)]}, </span>
                      {Number(d.slice(8))}
                      <span className="sr-only">{` ${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}: ${list.length ? `${list.length} item${list.length === 1 ? '' : 's'}` : 'nothing'}${off ? `, ${off.title}` : ''}`}</span>
                    </span>
                    {chips ? (
                      <>
                        {list.slice(0, maxChips).map((it) => {
                          const s = styleOf(it, data);
                          return (
                            <span key={it.id} className="flex min-w-0 items-center gap-1 rounded px-1 text-[0.7rem] leading-5" style={tileStyle(s)}>
                              <Glyph icon={s.icon} size={12} />
                              <span className="truncate-safe">{s.title}</span>
                            </span>
                          );
                        })}
                        {list.length > maxChips && <span className="text-[0.7rem] font-semibold">+{list.length - maxChips} more</span>}
                      </>
                    ) : (
                      <span className="flex flex-wrap justify-center gap-0.5">
                        {list.slice(0, 4).map((it) => (
                          <Dot key={it.id} color={it.kind === 'official' ? 'var(--muted)' : it.kind === 'assessment' ? 'var(--exam)' : styleOf(it, data).color} />
                        ))}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!chips && <p className="small muted">Each dot is one item that day, coloured by its course or type. Tap a day to see them.</p>}
    </div>
  );
}


export function DaySheetBody({ date }: { date: ISODate }) {
  const items = useItems(date, date, true);
  const actions = useActions();
  return (
    <>
      <DayList items={items} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => actions.show({ kind: 'new', date })}>
          <Icon icon={Plus} /> Add on this day
        </button>
      </div>
    </>
  );
}

// ---------- Agenda ----------

export function TrimesterView() {
  const data = useData();
  const actions = useActions();
  const cal = data.calendar;
  const lastDate = calendarEnd(cal);
  const first = startOfWeek(cal.classesStart);
  const weeks = Math.ceil((diffDays(lastDate, first) + 1) / 7);
  const items = useItems(first, addDays(first, weeks * 7 - 1), true);
  const official = useItems(first, addDays(first, weeks * 7 - 1)).filter((i) => i.kind === 'official');
  const byDay = groupByDate(items);
  const classCount = data.schedule.occurrences.length;
  const done = data.schedule.occurrences.filter((o) => o.date < data.today).length;
  const pct = classCount ? Math.round((done / classCount) * 100) : 0;

  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title={`${data.trimesterName} overview`} sub={`Classes ${formatDate(cal.classesStart)} – ${formatDate(cal.classesEnd, { year: true })} · calendar v${cal.version}`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Classes" value={String(classCount)} sub={`${done} done (${pct}%)`} />
        <Stat label="Courses" value={String(data.courses.length)} sub={`${data.courses.filter((c) => c.kind === 'lab').length} labs`} />
        <Stat label="Assessments" value={String(data.assessments.length)} sub={`${data.assessments.filter((a) => !a.done && a.date >= data.today).length} upcoming`} />
        <Stat label="Warnings" value={String(data.conflicts.length + data.clashes.length)} sub={data.conflicts.length + data.clashes.length ? 'See Today' : 'All clear'} />
      </div>
      <p className="small muted flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-3 w-3 rounded-sm bg-[var(--accent-soft)]" /> classes</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-3 w-3 rounded-sm bg-[var(--surface-2)]" /> no classes</span>
        <span>🌙 holiday</span>
        <span>🗓️ exam window</span>
        <span>⏸️ classes off</span>
        <span>🔁 makeup day</span>
        <span>📝 assessment</span>
      </p>
      <div className="card print-full max-w-full overflow-x-auto p-2" role="region" aria-label="Trimester weeks" tabIndex={0}>
        <table className="w-full min-w-[22rem] border-separate border-spacing-0.5 text-center">
          <thead>
            <tr>
              <th scope="col" className="small muted w-7 font-semibold">
                Wk
              </th>
              {WEEK.map((w) => (
                <th key={w} scope="col" className="small muted font-semibold">
                  {WEEKDAY_SHORT[w]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: weeks }, (_, w) => {
              const ws = addDays(first, w * 7);
              return (
                <tr key={ws}>
                  <th scope="row" className="small muted font-semibold">
                    {w + 1}
                  </th>
                  {eachDay(ws, addDays(ws, 6)).map((d) => {
                    const list = byDay.get(d) ?? [];
                    const off = list.find((i) => i.kind === 'official' && i.officialKind !== 'MAKEUP_DAY' && i.officialKind !== 'ACADEMIC' && i.officialKind !== 'PAYMENT');
                    const classes = list.filter((i) => i.kind === 'class').length;
                    const exams = list.filter((i) => i.kind === 'assessment');
                    const makeup = list.some((i) => i.officialKind === 'MAKEUP_DAY');
                    const s = off ? styleOf(off, data) : undefined;
                    return (
                      <td key={d} className="p-0">
                        <button
                          type="button"
                          onClick={() => actions.show({ kind: 'day', date: d })}
                          title={[formatDate(d, { weekday: true }), off?.title, classes ? `${classes} ${classes === 1 ? 'class' : 'classes'}` : '', makeup ? 'makeup day' : ''].filter(Boolean).join(' · ')}
                          aria-label={[formatDate(d, { weekday: true }), off?.title, `${classes} ${classes === 1 ? 'class' : 'classes'}`, exams.length ? `${exams.length} ${exams.length === 1 ? 'assessment' : 'assessments'}` : '', makeup ? 'makeup day' : ''].filter(Boolean).join(', ')}
                          className={`flex min-h-[var(--tap)] w-full flex-col items-center justify-center rounded text-xs leading-tight ${d === data.today ? 'ring-2 ring-[var(--accent)]' : ''}`}
                          style={s ? tileStyle(s) : classes ? { background: 'var(--accent-soft)' } : { background: 'var(--surface-2)' }}
                        >
                          <span className="tabular-nums">{formatDate(d).split(' ')[0]}</span>
                          <span aria-hidden="true">
                            <Glyph icon={s?.icon} size={14} />
                            {makeup ? '🔁' : ''}
                            {exams.length ? '📝' : ''}
                            {!s && classes ? '•'.repeat(Math.min(classes, 3)) : ''}
                          </span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section aria-labelledby="off-h">
        <h2 id="off-h" className="h2 mb-2">
          Official calendar
        </h2>
        <DayList items={official} />
      </section>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card p-3">
      <p className="small muted">{label}</p>
      <p className="h1 tabular-nums">{value}</p>
      <p className="small muted">{sub}</p>
    </div>
  );
}
