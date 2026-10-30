import { useMemo, type ReactNode } from 'react';
import { applyLayers, buildAgenda, groupByDate, spreadMultiDay, type AgendaItem } from '../../engine/agenda';
import { textOn } from '../../engine/colors';
import { formatDate, hmToMinutes, WEEKDAY_SHORT, weekdayOf } from '../../engine/dates';
import type { ISODate } from '../../engine/types';
import { useActions } from '../actions';
import { useData, type AppData } from '../data';
import { ItemRow, styleOf } from '../items';

/** Agenda items in a range with the user's layers applied. */
export function useItems(from: ISODate, to: ISODate, spread = false): AgendaItem[] {
  const data = useData();
  return useMemo(() => {
    const items = applyLayers(
      buildAgenda(
        {
          calendar: data.calendar,
          courses: data.courses,
          occurrences: data.schedule.occurrences,
          assessments: data.assessments,
          events: data.events,
          tasks: data.tasks,
        },
        from,
        to,
      ),
      data.layers,
    );
    return spread ? spreadMultiDay(items).filter((i) => i.date >= from && i.date <= to) : items;
  }, [data, from, to, spread]);
}

export function ViewHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-[var(--space)] flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2">
      {/* At least 12rem for the title, so header buttons wrap below it instead of squeezing it. */}
      <div className="min-w-0 flex-1 basis-[min(100%,12rem)]">
        <h1 className="h1 wrap-safe">{title}</h1>
        {sub && <p className="small muted wrap-safe">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function DayList({ items, empty = 'Nothing scheduled.' }: { items: readonly AgendaItem[]; empty?: string }) {
  const data = useData();
  const actions = useActions();
  if (!items.length) return <p className="muted py-2">{empty}</p>;
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {items.map((it) => (
        <li key={it.id} className="min-w-0">
          <ItemRow item={it} data={data} onOpen={actions.open} />
        </li>
      ))}
    </ul>
  );
}

export function GroupedList({ items, todayLabel = true }: { items: readonly AgendaItem[]; todayLabel?: boolean }) {
  const data = useData();
  const groups = groupByDate(items);
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space)]">
      {[...groups].map(([date, list]) => (
        <section key={date} aria-labelledby={`d-${date}`} className="min-w-0">
          <h2 id={`d-${date}`} className="small mb-1.5 font-bold uppercase tracking-wide text-[var(--muted)]">
            {formatDate(date, { weekday: true, year: date.slice(0, 4) !== data.today.slice(0, 4) })}
            {todayLabel && date === data.today && ' · Today'}
          </h2>
          <DayList items={list} />
        </section>
      ))}
    </div>
  );
}

// ---------- Time grid (tablet and desktop week view) ----------

const HOUR_PX = 56;

interface Placed {
  it: AgendaItem;
  top: number;
  height: number;
  lane: number;
  lanes: number;
}

function place(items: AgendaItem[], startMin: number): Placed[] {
  const timed = items
    .filter((i) => i.start)
    .map((it) => {
      const s = hmToMinutes(it.start!);
      const e = it.end ? Math.max(hmToMinutes(it.end), s + 20) : s + 45;
      return { it, s, e };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const out: Placed[] = [];
  let cluster: { it: AgendaItem; s: number; e: number; lane: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const c of cluster) out.push({ it: c.it, top: ((c.s - startMin) / 60) * HOUR_PX, height: ((c.e - c.s) / 60) * HOUR_PX, lane: c.lane, lanes });
    cluster = [];
  };
  for (const t of timed) {
    if (t.s >= clusterEnd) flush();
    const used = new Set(cluster.filter((c) => c.e > t.s).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    cluster.push({ ...t, lane });
    clusterEnd = Math.max(clusterEnd, t.e);
  }
  flush();
  return out;
}

export function TimeGrid({ days, items, data }: { days: ISODate[]; items: AgendaItem[]; data: AppData }) {
  const actions = useActions();
  const byDay = groupByDate(items);
  const timed = items.filter((i) => i.start);
  const minH = Math.min(8, ...timed.map((i) => Math.floor(hmToMinutes(i.start!) / 60)));
  const maxH = Math.max(18, ...timed.map((i) => Math.ceil(hmToMinutes(i.end ?? i.start!) / 60)));
  const hours = Array.from({ length: maxH - minH }, (_, i) => minH + i);
  const cols = `3.5rem repeat(${days.length}, minmax(6.5rem, 1fr))`;

  return (
    <div className="card print-full max-w-full overflow-x-auto" role="region" aria-label="Week grid" tabIndex={0}>
      <div className="grid min-w-min" style={{ gridTemplateColumns: cols }}>
        {/* Header row */}
        <div className="sticky left-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]" />
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => actions.show({ kind: 'day', date: d })}
            className={`min-h-[var(--tap)] border-b border-l border-[var(--border)] px-2 py-1 text-left hover:bg-[var(--surface-2)] ${d === data.today ? 'bg-[var(--accent-soft)]' : ''}`}
          >
            <span className="small block font-bold">{WEEKDAY_SHORT[weekdayOf(d)]}</span>
            <span className={`small ${d === data.today ? '' : 'muted'}`}>{formatDate(d)}</span>
          </button>
        ))}
        {/* All-day row */}
        <div className="small muted sticky left-0 z-20 border-b border-[var(--border)] bg-[var(--surface)] px-1 py-1 text-right">all-day</div>
        {days.map((d) => {
          const allDay = (byDay.get(d) ?? []).filter((i) => !i.start);
          return (
            <div key={d} className="flex min-w-0 flex-col gap-1 border-b border-l border-[var(--border)] p-1">
              {allDay.map((it) => (
                <GridChip key={it.id} it={it} data={data} onOpen={actions.open} />
              ))}
            </div>
          );
        })}
        {/* Timed body */}
        <div className="sticky left-0 z-20 bg-[var(--surface)]">
          {hours.map((h) => (
            <div key={h} className="small muted border-t border-[var(--border)] pr-1 text-right" style={{ height: HOUR_PX }}>
              {h % 12 === 0 ? 12 : h % 12}
              {h < 12 ? 'a' : 'p'}
            </div>
          ))}
        </div>
        {days.map((d) => (
          <div key={d} className="relative border-l border-[var(--border)]" style={{ height: hours.length * HOUR_PX }}>
            {hours.map((h) => (
              <div key={h} className="border-t border-[var(--border)]" style={{ height: HOUR_PX }} aria-hidden="true" />
            ))}
            {place(byDay.get(d) ?? [], minH * 60).map((p) => (
              <div
                key={p.it.id}
                className="absolute px-0.5"
                style={{ top: p.top, height: p.height, left: `${(p.lane / p.lanes) * 100}%`, width: `${100 / p.lanes}%` }}
              >
                <GridChip it={p.it} data={data} onOpen={actions.open} fill />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function GridChip({ it, data, onOpen, fill }: { it: AgendaItem; data: AppData; onOpen: (i: AgendaItem) => void; fill?: boolean }) {
  const s = styleOf(it, data);
  return (
    <button
      type="button"
      onClick={() => onOpen(it)}
      title={`${s.title}\n${s.subtitle}`}
      className={`relative flex w-full min-w-0 flex-col overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-left text-[0.75rem] leading-tight ${fill ? 'h-full' : 'min-h-6'}`}
      style={{ background: s.color, color: textOn(s.color), borderLeftColor: s.stripe }}
    >
      <span className={`truncate-safe font-semibold ${it.done ? 'line-through' : ''}`}>
        <span className="sr-only">{s.typeLabel}: </span>
        <span aria-hidden="true">{s.icon}</span> {s.title}
        {it.done && <span className="sr-only">, done</span>}
      </span>
      {fill ? <span className="truncate-safe">{s.subtitle}</span> : <span className="sr-only">{s.subtitle}</span>}
    </button>
  );
}

export function Dot({ color, icon }: { color: string; icon?: string }) {
  return (
    <span aria-hidden="true" className="inline-grid h-3 w-3 place-items-center rounded-full text-[0.5rem]" style={{ background: color }}>
      {icon}
    </span>
  );
}
