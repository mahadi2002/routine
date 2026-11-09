import { Glyph } from './glyph';
import { CalendarRange, Check, CreditCard, Landmark, type LucideIcon, Moon, Pause, Repeat } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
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
/**
 * The official calendar is printed in the book's own ink: a paper tile with an ink line icon, and the
 * teacher's red only for exams. Theme tokens, so it reads on paper and on the blackboard.
 */
const INK = { color: 'var(--surface-2)', fg: 'var(--text)' };
const RED = { color: 'var(--exam-soft)', fg: 'var(--exam-text)' };
export const OFFICIAL_STYLE: Record<string, { icon: LucideIcon; color: string; fg: string; label: string }> = {
  HOLIDAY: { icon: Moon, ...INK, label: 'Holiday' },
  BREAK: { icon: Pause, ...INK, label: 'Break' },
  SUSPENSION: { icon: Pause, ...INK, label: 'Classes off' },
  EXAM_WINDOW: { icon: CalendarRange, ...RED, label: 'Exam window' },
  MAKEUP_DAY: { icon: Repeat, ...INK, label: 'Makeup day' },
  PAYMENT: { icon: CreditCard, ...INK, label: 'Payment' },
  ACADEMIC: { icon: Landmark, ...INK, label: 'Academic' },
  HOLIDAY_EVENT: { icon: Moon, ...INK, label: 'Holiday' },
  EXAM: { icon: CalendarRange, ...RED, label: 'Exam' },
};

/** Background and text colour of an item's icon tile. */
export function tileStyle(s: Pick<ItemStyle, 'color' | 'fg'>): CSSProperties {
  return { background: s.color, color: s.fg ?? textOn(s.color) };
}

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
  icon: ReactNode;
  /** Type colour (chip). */
  color: string;
  /** Text colour on the chip, when it isn't worked out from `color` (theme colours). */
  fg?: string;
  /** For drawn exports (PDF, wallpaper): plain colours and a text glyph instead of theme colours and icons. */
  print: { icon: string; color: string; stripe: string };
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
      icon: <Icon icon={s.icon} size={18} />,
      color: s.color,
      fg: s.fg,
      stripe: s.fg,
      print: { icon: '', color: s.fg === RED.fg ? '#d7263d' : '#555b64', stripe: s.fg === RED.fg ? '#d7263d' : '#555b64' },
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
    const color = courseColor(course, data);
    return {
      icon: type?.icon ?? '🏫',
      color,
      stripe: color,
      print: { icon: type?.icon ?? '🏫', color, stripe: color },
      typeLabel: course?.kind === 'lab' ? 'Lab' : 'Class',
      title: course ? `${course.code} · ${course.title}` : 'Class',
      subtitle: [time, placeLabel(o), ...notes].filter(Boolean).join(' · '),
    };
  }
  const typeLabel = it.kind === 'assessment' ? assessmentLabel(it.typeId, course?.kind ?? 'theory', data.types) : (type?.label ?? '');
  const title =
    it.kind === 'assessment' ? `${typeLabel}${it.title ? `: ${it.title}` : ''}${course ? ` · ${course.code}` : ''}` : it.title;
  const icon = it.kind === 'event' && cat ? cat.icon : (type?.icon ?? '📌');
  const color = type?.color ?? '#64748b';
  const stripe = course ? courseColor(course, data) : (cat?.color ?? type?.color ?? '#64748b');
  // Exams and CTs are always the palette's exam colour, in both themes.
  const exam = it.kind === 'assessment';
  return {
    icon,
    color: exam ? 'var(--exam-soft)' : color,
    fg: exam ? 'var(--exam-text)' : undefined,
    stripe,
    print: { icon, color, stripe },
    typeLabel: it.kind === 'event' && cat ? cat.name : typeLabel,
    title,
    subtitle: [time, it.room, course && it.kind !== 'assessment' ? course.code : undefined].filter(Boolean).join(' · '),
  };
}

export function ItemRow({ item, data, onOpen, compact, wrap }: { item: AgendaItem; data: AppData; onOpen: (it: AgendaItem) => void; compact?: boolean; wrap?: boolean }) {
  const s = styleOf(item, data);
  const done = item.done;
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="item-row card relative flex w-full min-w-0 items-stretch text-left"
    >
      <span className={`flex min-w-0 flex-1 items-center gap-3 ${compact ? 'px-2 py-1.5' : 'px-2 py-2.5'}`}>
        <span
          aria-hidden="true"
          className="swatch-edge grid h-9 w-9 shrink-0 place-items-center rounded-[var(--radius)] text-lg"
          style={tileStyle(s)}
        >
          <Glyph icon={s.icon} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold wrap-safe ${wrap ? '' : 'line-clamp-2'}`} title={s.title}>
            <span className="sr-only">{s.typeLabel}: </span>
            <span className={`strike ${done ? 'done' : ''}`}>{s.title}</span>
          </span>
          <span className="small muted flex min-w-0 items-center gap-1.5" title={s.subtitle}>
            {/* The course's (or category's) colour, as a small mark beside its name. */}
            {s.stripe !== s.color && <span aria-hidden="true" className="swatch-edge h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: s.stripe }} />}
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
