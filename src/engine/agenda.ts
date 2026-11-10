import { eachDay, inRange } from './dates';
import { expandWeekly, removalRules } from './schedule';
import { isDoneOn, taskDates } from './taskRepeat';
import type {
  Assessment,
  CalendarVersion,
  Category,
  ClassOccurrence,
  Course,
  CourseKind,
  CustomEvent,
  EventTypeId,
  HM,
  ISODate,
  OfficialEventKind,
  Task,
  TaskLog,
} from './types';

export type ItemKind = 'class' | 'assessment' | 'event' | 'task' | 'official';

/** One thing on a day, in a shape every view and export can use. */
export interface AgendaItem {
  id: string;
  kind: ItemKind;
  date: ISODate;
  /** Last day for multi-day official items. */
  endDate?: ISODate;
  /** First day of a multi-day official item that began before the range (`date` is then the range's first day). */
  firstDate?: ISODate;
  start?: HM;
  end?: HM;
  title: string;
  typeId: EventTypeId;
  courseId?: string;
  categoryId?: string;
  officialKind?: OfficialEventKind | 'HOLIDAY' | 'BREAK' | 'SUSPENSION' | 'EXAM_WINDOW' | 'MAKEUP_DAY';
  room?: string;
  done?: boolean;
  tentative?: boolean;
  /** The source record id (assessment, event, task) or class key. */
  refId: string;
  occurrence?: ClassOccurrence;
}

export interface AgendaInput {
  calendar: CalendarVersion;
  courses: readonly Course[];
  occurrences: readonly ClassOccurrence[];
  assessments: readonly Assessment[];
  events: readonly CustomEvent[];
  tasks: readonly Task[];
  /** Ticks for the days of repeating tasks, by `taskLogKey`. */
  taskLogs?: ReadonlyMap<string, TaskLog>;
}

/** Dates a custom event happens on. */
export function eventDates(ev: CustomEvent, from: ISODate, to: ISODate): ISODate[] {
  if (!ev.repeat) return inRange(ev.date, from, to) ? [ev.date] : [];
  const start = ev.date > from ? ev.date : from;
  const until = ev.repeat.until < to ? ev.repeat.until : to;
  const ex = new Set(ev.exdates ?? []);
  return expandWeekly(ev.repeat.days, start, until).filter((d) => !ex.has(d));
}

export function buildAgenda(input: AgendaInput, from: ISODate, to: ISODate): AgendaItem[] {
  const courses = new Map(input.courses.map((c) => [c.id, c]));
  const items: AgendaItem[] = [];

  for (const o of input.occurrences) {
    if (!inRange(o.date, from, to)) continue;
    const c = courses.get(o.courseId);
    items.push({
      id: `class:${o.key}:${o.start}`,
      kind: 'class',
      date: o.date,
      start: o.start,
      end: o.end,
      title: c ? `${c.code} ${c.title}` : 'Class',
      typeId: 'class',
      courseId: o.courseId,
      room: o.room,
      refId: o.key,
      occurrence: o,
    });
  }
  for (const a of input.assessments) {
    if (!inRange(a.date, from, to)) continue;
    items.push({
      id: `assessment:${a.id}`,
      kind: 'assessment',
      date: a.date,
      start: a.start,
      end: a.end,
      title: a.title ?? '',
      typeId: a.type,
      courseId: a.courseId,
      done: a.done,
      refId: a.id,
    });
  }
  for (const ev of input.events) {
    for (const d of eventDates(ev, from, to)) {
      items.push({
        id: `event:${ev.id}:${d}`,
        kind: 'event',
        date: d,
        start: ev.allDay ? undefined : ev.start,
        end: ev.allDay ? undefined : ev.end,
        title: ev.title,
        typeId: 'custom',
        courseId: ev.courseId,
        categoryId: ev.categoryId,
        room: ev.location,
        refId: ev.id,
      });
    }
  }
  const taskLogs = input.taskLogs ?? new Map<string, TaskLog>();
  for (const t of input.tasks) {
    // A time period sits in the day like an event; a deadline shows at its time; a span ends on `due`.
    const period = t.timing?.mode === 'period' ? t.timing : undefined;
    for (const d of taskDates(t, from, to)) {
      items.push({
        // Each day of a repeating task is its own item, ticked on its own.
        id: t.repeat ? `task:${t.id}:${d}` : `task:${t.id}`,
        kind: 'task',
        date: d,
        start: period ? period.start : t.dueTime,
        end: period?.end,
        title: t.title,
        typeId: 'task',
        courseId: t.courseId,
        categoryId: t.categoryId,
        done: isDoneOn(t, d, taskLogs),
        refId: t.id,
      });
    }
  }
  const cal = input.calendar;
  for (const r of removalRules(cal)) {
    const end = r.end ?? r.start;
    if (end < from || r.start > to) continue;
    items.push({
      id: `official:${r.id}`,
      kind: 'official',
      date: r.start < from ? from : r.start,
      endDate: r.end,
      firstDate: r.start < from ? r.start : undefined,
      title: r.type === 'HOLIDAY' ? `Holiday: ${r.title}` : r.title,
      typeId: 'custom',
      officialKind: r.type,
      tentative: r.tentative,
      refId: r.id,
    });
  }
  for (const r of cal.rules) {
    if (r.type !== 'MAKEUP_DAY' || !inRange(r.date, from, to)) continue;
    items.push({
      id: `official:${r.id}`,
      kind: 'official',
      date: r.date,
      title: r.title ?? 'Makeup day',
      typeId: 'custom',
      officialKind: 'MAKEUP_DAY',
      refId: r.id,
    });
  }
  for (const e of cal.events) {
    // A multi-day event shows in every range it overlaps, not only the one holding its first day.
    if ((e.end ?? e.start) < from || e.start > to) continue;
    items.push({
      id: `official:${e.id}`,
      kind: 'official',
      date: e.start < from ? from : e.start,
      endDate: e.end,
      firstDate: e.start < from ? e.start : undefined,
      title: e.title,
      typeId: 'custom',
      officialKind: e.kind,
      tentative: e.tentative,
      refId: e.id,
    });
  }
  return sortItems(items);
}

const KIND_ORDER: Record<ItemKind, number> = { official: 0, assessment: 1, class: 2, event: 3, task: 4 };

/** All-day first, then by time. */
export function sortItems(items: AgendaItem[]): AgendaItem[] {
  return items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.start ?? '').localeCompare(b.start ?? '') ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.localeCompare(b.title),
  );
}

export function groupByDate(items: readonly AgendaItem[]): Map<ISODate, AgendaItem[]> {
  const m = new Map<ISODate, AgendaItem[]>();
  for (const it of items) {
    const list = m.get(it.date);
    if (list) list.push(it);
    else m.set(it.date, [it]);
  }
  return m;
}

/** Multi-day official items expanded onto every day they cover (for month and week grids). */
export function spreadMultiDay(items: readonly AgendaItem[]): AgendaItem[] {
  const out: AgendaItem[] = [];
  for (const it of items) {
    if (!it.endDate || it.endDate === it.date) out.push(it);
    else for (const d of eachDay(it.date, it.endDate)) out.push({ ...it, date: d, id: `${it.id}@${d}` });
  }
  return out;
}

// ---------- Layers and filters ----------

export interface Layers {
  hiddenCourseIds: readonly string[];
  hiddenCategoryIds: readonly string[];
  showOfficial: boolean;
  showTasks: boolean;
}

export function applyLayers(items: readonly AgendaItem[], layers: Layers): AgendaItem[] {
  const hc = new Set(layers.hiddenCourseIds);
  const hcat = new Set(layers.hiddenCategoryIds);
  return items.filter((it) => {
    if (it.courseId && hc.has(it.courseId)) return false;
    if (it.categoryId && hcat.has(it.categoryId)) return false;
    if (it.kind === 'official' && !layers.showOfficial) return false;
    if (it.kind === 'task' && !layers.showTasks) return false;
    return true;
  });
}

/** Download filters (PLAN.md "Downloads"). Empty arrays mean "all". */
export interface ExportFilter {
  from: ISODate;
  to: ISODate;
  courseIds: string[];
  typeIds: EventTypeId[];
  courseKinds: CourseKind[];
  includeOfficial: boolean;
  includeCompleted: boolean;
  showRoom: boolean;
  showTeacher: boolean;
}

export function applyFilter(items: readonly AgendaItem[], f: ExportFilter, courses: readonly Course[]): AgendaItem[] {
  const kinds = new Map(courses.map((c) => [c.id, c.kind]));
  return items.filter((it) => {
    if (!inRange(it.date, f.from, f.to) && !(it.endDate && it.date <= f.to && it.endDate >= f.from)) return false;
    if (it.kind === 'official') return f.includeOfficial;
    if (!f.includeCompleted && it.done) return false;
    if (f.typeIds.length && !f.typeIds.includes(it.typeId)) return false;
    if (it.courseId) {
      if (f.courseIds.length && !f.courseIds.includes(it.courseId)) return false;
      const k = kinds.get(it.courseId);
      if (f.courseKinds.length && k && !f.courseKinds.includes(k)) return false;
    } else if (f.courseIds.length) {
      return false;
    }
    return true;
  });
}

export function search(items: readonly AgendaItem[], query: string, courses: readonly Course[], categories: readonly Category[]): AgendaItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const courseText = new Map(courses.map((c) => [c.id, `${c.code} ${c.title} ${c.teacher} ${c.section}`.toLowerCase()]));
  const catText = new Map(categories.map((c) => [c.id, c.name.toLowerCase()]));
  return items.filter((it) => {
    const hay = [it.title, it.room ?? '', it.courseId ? courseText.get(it.courseId) : '', it.categoryId ? catText.get(it.categoryId) : '', it.typeId]
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}

