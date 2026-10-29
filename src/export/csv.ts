import type { AgendaItem } from '../engine/agenda';
import { WEEKDAY_SHORT, weekdayOf } from '../engine/dates';
import { assessmentLabel } from '../engine/eventTypes';
import type { Category, Course, EventTypeStyle } from '../engine/types';

/** Quotes a CSV cell and defuses spreadsheet formulas (cells starting with = + - @). */
export function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCsv(
  items: readonly AgendaItem[],
  opts: { courses: readonly Course[]; categories: readonly Category[]; types: readonly EventTypeStyle[]; showRoom: boolean; showTeacher: boolean },
): string {
  const courses = new Map(opts.courses.map((c) => [c.id, c]));
  const cats = new Map(opts.categories.map((c) => [c.id, c]));
  const header = ['Date', 'Day', 'Start', 'End', 'Type', 'Course', 'Title', ...(opts.showRoom ? ['Room'] : []), ...(opts.showTeacher ? ['Teacher'] : []), 'Category', 'Done'];
  const rows = items.map((it) => {
    const c = it.courseId ? courses.get(it.courseId) : undefined;
    const type =
      it.kind === 'official'
        ? 'Official'
        : it.kind === 'class'
          ? c?.kind === 'lab'
            ? 'Lab'
            : 'Class'
          : it.kind === 'assessment'
            ? assessmentLabel(it.typeId, c?.kind ?? 'theory', opts.types)
            : (opts.types.find((t) => t.id === it.typeId)?.label ?? it.kind);
    const title = it.kind === 'class' ? (c?.title ?? '') : it.title;
    return [
      it.date,
      WEEKDAY_SHORT[weekdayOf(it.date)],
      it.start ?? '',
      it.end ?? '',
      type,
      c?.code ?? '',
      title,
      ...(opts.showRoom ? [it.room ?? ''] : []),
      ...(opts.showTeacher ? [c?.teacher ?? ''] : []),
      it.categoryId ? (cats.get(it.categoryId)?.name ?? '') : '',
      it.done ? 'yes' : '',
    ];
  });
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
