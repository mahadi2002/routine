import { Check } from 'lucide-react';
import { Icon } from './icons';
import type { AgendaItem } from '../engine/agenda';
import { lighten, textOn } from '../engine/colors';
import { formatDate, formatTime, WEEKDAY_SHORT } from '../engine/dates';
import { assessmentLabel } from '../engine/eventTypes';
import { classPlace } from '../engine/today';
import type { ClassOccurrence, Course } from '../engine/types';
import type { AppData } from './data';

/** "Room 301", or "Online" for a makeup-day class. */
export function placeLabel(o: Pick<ClassOccurrence, 'isMakeup' | 'room'>): string | undefined {
  const p = classPlace(o);
  return p && (p === 'Online' ? p : `Room ${p}`);
}

/** Fixed system styles for official items (PLAN.md: not user-pickable). */
export const OFFICIAL_STYLE: Record<string, { icon: string; color: string; label: string }> = {
  HOLIDAY: { icon: '🌙', color: '#475569', label: 'Holiday' },
  BREAK: { icon: '⏸️', color: '#475569', label: 'Break' },
  SUSPENSION: { icon: '⏸️', color: '#475569', label: 'Classes off' },
  EXAM_WINDOW: { icon: '🗓️', color: '#334155', label: 'Exam window' },
  MAKEUP_DAY: { icon: '🔁', color: '#0f766e', label: 'Makeup day' },
  PAYMENT: { icon: '💳', color: '#1e293b', label: 'Payment' },
  ACADEMIC: { icon: '🏛️', color: '#1e293b', label: 'Academic' },
  HOLIDAY_EVENT: { icon: '🌙', color: '#475569', label: 'Holiday' },
  EXAM: { icon: '🗓️', color: '#334155', label: 'Exam' },
};

/** Course colour; a linked lab uses a lighter shade of its theory course. */
export function courseColor(c: Course | undefined, data: Pick<AppData, 'courseById'>): string {
  if (!c) return '#64748b';
  if (c.kind === 'lab' && c.linkedCourseId) {
    const theory = data.courseById.get(c.linkedCourseId);
    if (theory) return lighten(theory.color, 0.45);
  }
  return c.color;
}

export interface ItemStyle {
  icon: string;
  /** Type colour (chip). */
  color: string;
  /** Course or category colour (left stripe). */
  stripe: string;
  typeLabel: string;
  title: string;
  subtitle: string;
}

export function styleOf(it: AgendaItem, data: AppData): ItemStyle {
  const course = it.courseId ? data.courseById.get(it.courseId) : undefined;
  const cat = it.categoryId ? data.categoryById.get(it.categoryId) : undefined;
  const type = data.typeById.get(it.typeId);
  const time = it.start ? `${formatTime(it.start)}${it.end ? ` – ${formatTime(it.end)}` : ''}` : 'All day';
  if (it.kind === 'official') {
    const s = OFFICIAL_STYLE[it.officialKind ?? 'ACADEMIC'] ?? OFFICIAL_STYLE.ACADEMIC!;
    return {
      icon: s.icon,
      color: s.color,
      stripe: s.color,
      typeLabel: s.label,
      title: it.title + (it.tentative ? ' (tentative)' : ''),
      subtitle: it.endDate && it.endDate !== it.date ? `Until ${formatDate(it.endDate, { weekday: true })}` : 'Official calendar',
    };
  }
  if (it.kind === 'class') {
    const o = it.occurrence!;
    const notes: string[] = [];
    if (o.isMakeup) notes.push(`makeup for ${WEEKDAY_SHORT[o.makeupFor!]}`);
    if (o.movedFrom) notes.push(`moved from ${formatDate(o.movedFrom)}`);
    if (o.isExtra) notes.push('extra class');
    return {
      icon: type?.icon ?? '🏫',
      color: courseColor(course, data),
      stripe: courseColor(course, data),
      typeLabel: course?.kind === 'lab' ? 'Lab' : 'Class',
      title: course ? `${course.code} · ${course.title}` : 'Class',
      subtitle: [time, placeLabel(o), `#${o.classNo}`, ...notes].filter(Boolean).join(' · '),
    };
  }
  const typeLabel = it.kind === 'assessment' ? assessmentLabel(it.typeId, course?.kind ?? 'theory', data.types) : (type?.label ?? '');
  const title =
    it.kind === 'assessment' ? `${typeLabel}${it.title ? `: ${it.title}` : ''}${course ? ` · ${course.code}` : ''}` : it.title;
  return {
    icon: it.kind === 'event' && cat ? cat.icon : (type?.icon ?? '📌'),
    color: type?.color ?? '#64748b',
    stripe: course ? courseColor(course, data) : (cat?.color ?? type?.color ?? '#64748b'),
    typeLabel: it.kind === 'event' && cat ? cat.name : typeLabel,
    title,
    subtitle: [time, it.room, course && it.kind !== 'assessment' ? course.code : undefined].filter(Boolean).join(' · '),
  };
}

export function ItemRow({ item, data, onOpen, compact }: { item: AgendaItem; data: AppData; onOpen: (it: AgendaItem) => void; compact?: boolean }) {
  const s = styleOf(item, data);
  const done = item.done;
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="item-row card relative flex w-full min-w-0 items-stretch text-left"
    >
      <span className={`flex min-w-0 flex-1 items-center gap-3 ${compact ? 'px-1 py-1.5' : 'px-1 py-2.5'}`}>
        <span
          aria-hidden="true"
          className="swatch-edge grid h-9 w-9 shrink-0 place-items-center rounded-[var(--radius)] text-lg"
          style={{ background: s.color, color: textOn(s.color) }}
        >
          {s.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate-safe font-semibold ${done ? 'line-through' : ''}`} title={s.title}>
            <span className="sr-only">{s.typeLabel}: </span>
            {s.title}
          </span>
          <span className="small muted flex min-w-0 items-center gap-1.5" title={s.subtitle}>
            {/* The course's (or category's) colour, as a small mark beside its name. */}
            <span aria-hidden="true" className="swatch-edge h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: s.stripe }} />
            <span className="truncate-safe">{s.subtitle}</span>
          </span>
        </span>
        {done && (
          <span className="small inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent)]">
            <Icon icon={Check} size={16} /> Done
          </span>
        )}
      </span>
    </button>
  );
}
