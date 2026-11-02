import { applyLayers, buildAgenda } from '../engine/agenda';
import { addDays } from '../engine/dates';
import { DEFAULT_EVENT_TYPES } from '../engine/eventTypes';
import { reminderPrefs } from '../engine/reminders';
import { calendarEnd, generateSchedule } from '../engine/schedule';
import type { Assessment, CalendarVersion, Category, Course, CustomEvent, EventTypeStyle, ISODate, Task, TaskLog } from '../engine/types';
import { buildIcs } from './ics';

/**
 * The subscribed calendar feed: the student's synced records turned into the same .ics the app downloads, with their
 * reminders. Pure, so the Edge Function and the tests share it.
 */

export interface FeedRecord {
  tbl: string;
  data: unknown;
}

export interface FeedInput {
  records: readonly FeedRecord[];
  /** Every calendar version known for the student's trimester (bundled and published); the newest wins. */
  calendars: readonly CalendarVersion[];
  defaultTrimesterId: string;
  trimesterName?: (trimesterId: string) => string | undefined;
  now?: Date;
}

/** Which trimester the feed covers, from the student's settings. */
export function feedTrimester(records: readonly FeedRecord[], fallback: string): string {
  const s = records.find((r) => r.tbl === 'settings' && (r.data as { key?: string }).key === 'activeTrimester');
  const v = (s?.data as { value?: unknown } | undefined)?.value;
  return typeof v === 'string' ? v : fallback;
}

export function buildFeed(input: FeedInput): string {
  const of = <T,>(tbl: string) => input.records.filter((r) => r.tbl === tbl).map((r) => r.data as T);
  const settings = new Map(of<{ key: string; value: unknown }>('settings').map((s) => [s.key, s.value]));
  const trimesterId = feedTrimester(input.records, input.defaultTrimesterId);
  const calendar = [...input.calendars].filter((c) => c.trimesterId === trimesterId).sort((a, b) => b.version - a.version)[0];
  const calName = `রুটিন ${input.trimesterName?.(trimesterId) ?? ''}`.trim();
  if (!calendar) return buildIcs({ calendar: EMPTY, courses: [], types: [], items: [], showRoom: true, showTeacher: true, calName, now: input.now });

  const courses = of<Course>('courses').filter((c) => c.trimesterId === trimesterId);
  const ids = new Set(courses.map((c) => c.id));
  const categories = of<Category>('categories');
  const saved = settings.get('eventTypes');
  const types = Array.isArray(saved) && saved.length ? (saved as EventTypeStyle[]) : [...DEFAULT_EVENT_TYPES];
  const from: ISODate = addDays(calendar.classesStart, -30);
  const items = applyLayers(
    buildAgenda(
      {
        calendar,
        courses,
        occurrences: generateSchedule(courses, calendar).occurrences,
        assessments: of<Assessment>('assessments').filter((a) => ids.has(a.courseId)),
        events: of<CustomEvent>('events'),
        tasks: of<Task>('tasks'),
        taskLogs: new Map(of<TaskLog>('taskLogs').map((l) => [l.key, l])),
      },
      from,
      calendarEnd(calendar),
    ),
    {
      hiddenCourseIds: courses.filter((c) => c.hidden).map((c) => c.id),
      hiddenCategoryIds: categories.filter((c) => c.hidden).map((c) => c.id),
      showOfficial: (settings.get('showOfficial') as boolean | undefined) ?? true,
      showTasks: (settings.get('showTasks') as boolean | undefined) ?? true,
    },
  );
  return buildIcs({ calendar, courses, types, items, showRoom: true, showTeacher: true, calName, now: input.now, reminders: reminderPrefs(settings.get('reminders')) });
}

const EMPTY: CalendarVersion = { id: 'none', trimesterId: '', version: 0, publishedAt: '1970-01-01', classesStart: '1970-01-01', classesEnd: '1970-01-01', rules: [], events: [] };
