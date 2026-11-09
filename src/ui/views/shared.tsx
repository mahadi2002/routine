import { useMemo, type ReactNode } from 'react';
import { applyLayers, buildAgenda, groupByDate, spreadMultiDay, type AgendaItem } from '../../engine/agenda';
import { formatDate } from '../../engine/dates';
import type { ISODate } from '../../engine/types';
import { useActions } from '../actions';
import { useData } from '../data';
import { ItemRow } from '../items';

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
          taskLogs: data.taskLogs,
        },
        from,
        to,
      ),
      data.layers,
    );
    return spread ? spreadMultiDay(items).filter((i) => i.date >= from && i.date <= to) : items;
  }, [data, from, to, spread]);
}

export function ViewHeader({ title, sub, children, quietTitle, greeting }: { title: string; sub?: ReactNode; children?: ReactNode; quietTitle?: boolean; greeting?: boolean }) {
  return (
    <header className="view-head mb-[var(--space)] flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2">
      {/* At least 12rem for the title, so header buttons wrap below it instead of squeezing it. */}
      <div className="min-w-0 flex-1 basis-[min(100%,12rem)]">
        <h1 className={quietTitle ? 'sr-only' : `h1 wrap-safe ${greeting ? 'greeting-font' : ''}`}>{title}</h1>
        {sub && <p className={quietTitle ? 'h2 wrap-safe' : 'small muted wrap-safe'}>{sub}</p>}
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
          <h2 id={`d-${date}`} className="mb-1.5 font-semibold text-[var(--muted)]">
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

export function Dot({ color, icon }: { color: string; icon?: string }) {
  return (
    <span aria-hidden="true" className="inline-grid h-3 w-3 place-items-center rounded-full text-[0.5rem]" style={{ background: color }}>
      {icon}
    </span>
  );
}
