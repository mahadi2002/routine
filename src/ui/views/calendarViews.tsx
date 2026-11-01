import { CalendarCheck, ChevronLeft, ChevronRight, Moon, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, addMonths, diffDays, eachDay, endOfMonth, formatDate, formatMonth, formatTime, startOfMonth, startOfWeek, MONTH_SHORT, WEEK, WEEKDAY_SHORT, weekdayOf } from '../../engine/dates';
import { groupByDate } from '../../engine/agenda';
import { calendarEnd, removalOn } from '../../engine/schedule';
import { useActions } from '../actions';
import { Empty } from '../components';
import { Icon } from '../icons';
import { useData } from '../data';
import { useLayout, useMedia } from '../hooks';
import { courseColor, styleOf, tileStyle } from '../items';
import { DayList, Dot, GroupedList, useItems, ViewHeader } from './shared';
import type { AgendaItem } from '../../engine/agenda';
import { weekSheet } from '../../engine/routineSheet';
import type { ISODate } from '../../engine/types';

// ---------- Day ----------

export function DayView() {
  const data = useData();
  const [day, setDay] = useState<ISODate>(data.today);
  const off = removalOn(data.calendar, day);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ViewHeader title={formatDate(day, { weekday: true, year: true })} sub={day === data.today ? 'Today' : undefined}>
        <Pager label="" onPrev={() => setDay(addDays(day, -1))} onNext={() => setDay(addDays(day, 1))} onToday={() => setDay(data.today)} />
      </ViewHeader>
      {off && (
        <p className="card pad">
          No classes: {off.title}
          {off.tentative ? ' (tentative)' : ''}.
        </p>
      )}
      <DaySheetBody date={day} />
    </div>
  );
}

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
  const wideTablet = useMedia('(min-width: 800px)');
  const [anchor, setAnchor] = useState<ISODate>(data.today);
  const span = layout === 'desktop' ? 7 : layout === 'tablet' ? (wideTablet ? 5 : 3) : 7;
  const start = span === 7 ? startOfWeek(anchor) : anchor;
  const allDays = eachDay(start, addDays(start, span - 1));
  const items = useItems(allDays[0]!, allDays.at(-1)!, true);
  // Friday is the weekend in Bangladesh: show it only when something is on.
  const days = span === 7 ? allDays.filter((d) => weekdayOf(d) !== 'FRI' || items.some((i) => i.date === d)) : allDays;
  const label = `${formatDate(days[0]!)} – ${formatDate(days.at(-1)!, { year: true })}`;
  const pager = (
    <Pager
      label={label}
      onPrev={() => setAnchor(addDays(anchor, -span))}
      onNext={() => setAnchor(addDays(anchor, span))}
      onToday={() => setAnchor(data.today)}
    />
  );

  if (layout === 'phone') return <PhoneWeek anchor={anchor} setAnchor={setAnchor} />;
  const others = items.filter((i) => i.kind !== 'class');
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      <ViewHeader title="Week">{pager}</ViewHeader>
      <RoutineSheet dates={allDays.filter((d) => span === 7 || days.includes(d))} items={items} />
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
                const item = items.find((i) => i.kind === 'class' && i.occurrence?.key === cell.occurrence?.key && i.start === cell.start);
                return (
                  <td key={d} rowSpan={cell.rows}>
                    <button
                      type="button"
                      className="sheet-class"
                      onClick={() => item && actions.open(item)}
                      aria-label={`${cell.code}${cell.section ? ` section ${cell.section}` : ''}, ${formatTime(cell.start)} to ${formatTime(cell.end)}${cell.room ? `, room ${cell.room}` : ''}`}
                    >
                      <span className="flex items-center gap-1.5 font-semibold">
                        <span aria-hidden="true" className="swatch-edge h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: course ? courseColor(course, data) : undefined }} />
                        <span className="num">{cell.code}</span>
                      </span>
                      <span className="small muted block">
                        {[cell.section && `Sec ${cell.section}`, cell.room, cell.occurrence?.isMakeup && 'makeup'].filter(Boolean).join(' · ')}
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

/** Phone: a day strip (swipe or tap) plus the selected day's list. */
function PhoneWeek({ anchor, setAnchor }: { anchor: ISODate; setAnchor: (d: ISODate) => void }) {
  const data = useData();
  const start = startOfWeek(anchor);
  const days = eachDay(start, addDays(start, 6));
  const items = useItems(start, addDays(start, 6), true);
  const byDay = groupByDate(items);
  const [touchX, setTouchX] = useState<number | null>(null);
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
      <ViewHeader title="Week" sub={`${formatDate(days[0]!)} – ${formatDate(days[6]!, { year: true })}`}>
        <button type="button" className="btn" aria-label="Previous week" onClick={() => setAnchor(addDays(anchor, -7))}>
          <Icon icon={ChevronLeft} />
        </button>
        <button type="button" className="btn" aria-label="Next week" onClick={() => setAnchor(addDays(anchor, 7))}>
          <Icon icon={ChevronRight} />
        </button>
      </ViewHeader>
      <div role="tablist" aria-label="Days of the week" className="grid grid-cols-7 gap-0.5">
        {days.map((d) => {
          const sel = d === anchor;
          const count = (byDay.get(d) ?? []).filter((i) => i.kind !== 'official').length;
          const off = removalOn(data.calendar, d);
          return (
            <button
              key={d}
              role="tab"
              type="button"
              aria-selected={sel}
              onClick={() => setAnchor(d)}
              className={`relative flex min-h-14 min-w-0 flex-col items-center justify-center overflow-hidden rounded-lg ${sel ? 'bg-[var(--accent)] text-[var(--accent-text)]' : d === data.today ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]'}`}
            >
              <span className="text-[0.7rem] font-semibold uppercase">{WEEKDAY_SHORT[weekdayOf(d)]}</span>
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
      <h2 className="h2">{formatDate(anchor, { weekday: true })}</h2>
      <DayList items={byDay.get(anchor) ?? []} />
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
                              <span aria-hidden="true">{s.icon}</span>
                              <span className="truncate-safe">{s.title}</span>
                            </span>
                          );
                        })}
                        {list.length > maxChips && <span className="text-[0.7rem] font-semibold">+{list.length - maxChips} more</span>}
                      </>
                    ) : (
                      <span className="flex flex-wrap justify-center gap-0.5">
                        {list.slice(0, 4).map((it) => (
                          <Dot key={it.id} color={styleOf(it, data).color} />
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

export function AgendaView() {
  const data = useData();
  const [showPast, setShowPast] = useState(false);
  const [classes, setClasses] = useState(false);
  const lastEvent = calendarEnd(data.calendar);
  const from = showPast ? data.calendar.classesStart : data.today;
  const all = useItems(from, addDays(lastEvent, 30));
  const items = useMemo(() => all.filter((i) => classes || i.kind !== 'class'), [all, classes]);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ViewHeader title="Agenda" sub={showPast ? 'Whole trimester' : 'From today'}>
        <button type="button" className="btn" aria-pressed={classes} onClick={() => setClasses(!classes)}>
          {classes ? 'Hide classes' : 'Show classes'}
        </button>
        <button type="button" className="btn" aria-pressed={showPast} onClick={() => setShowPast(!showPast)}>
          {showPast ? 'Hide past' : 'Show past'}
        </button>
      </ViewHeader>
      {items.length ? <GroupedList items={items} /> : <Empty icon={CalendarCheck} title="Nothing coming up" />}
    </div>
  );
}

// ---------- Trimester overview ----------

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
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr))]">
        <Stat label="Classes" value={String(classCount)} sub={`${done} done (${pct}%)`} />
        <Stat label="Courses" value={String(data.courses.length)} sub={`${data.courses.filter((c) => c.kind === 'lab').length} labs`} />
        <Stat label="Assessments" value={String(data.assessments.length)} sub={`${data.assessments.filter((a) => !a.done && a.date >= data.today).length} upcoming`} />
        <Stat label="Warnings" value={String(data.conflicts.length)} sub={data.conflicts.length ? 'See Today' : 'All clear'} />
      </div>
      <div className="card print-full max-w-full overflow-x-auto p-2" role="region" aria-label="Trimester weeks" tabIndex={0}>
        <table className="w-full min-w-[22rem] border-separate border-spacing-0.5 text-center">
          <thead>
            <tr>
              <th scope="col" className="small muted w-10 font-semibold">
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
                          title={[formatDate(d, { weekday: true }), off?.title, classes ? `${classes} classes` : '', makeup ? 'makeup day' : ''].filter(Boolean).join(' · ')}
                          aria-label={[formatDate(d, { weekday: true }), off?.title, `${classes} classes`, exams.length ? `${exams.length} assessments` : '', makeup ? 'makeup day' : ''].filter(Boolean).join(', ')}
                          className={`flex min-h-[var(--tap)] w-full flex-col items-center justify-center rounded text-[0.7rem] leading-tight ${d === data.today ? 'ring-2 ring-[var(--accent)]' : ''}`}
                          style={s ? tileStyle(s) : classes ? { background: 'var(--accent-soft)' } : { background: 'var(--surface-2)' }}
                        >
                          <span className="tabular-nums">{formatDate(d).split(' ')[0]}</span>
                          <span aria-hidden="true">
                            {s?.icon ?? ''}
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
        <p className="small muted p-1">🌙 holiday · 🗓️ exam window · ⏸️ classes off · 🔁 makeup day · 📝 assessment · • classes</p>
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
