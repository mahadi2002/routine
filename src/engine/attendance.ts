import type { ClassLog, ClassOccurrence, HM, ISODate } from './types';

export interface AttendanceStats {
  /** All classes of the course in the trimester. */
  total: number;
  /** Classes that have started: before today, or today at or after their start time. */
  held: number;
  present: number;
  absent: number;
  /** Held classes with no tick. */
  unmarked: number;
  /** present / (present + absent), 0–100, or null before any tick. */
  pct: number | null;
  /** Absences still allowed over the whole trimester before dropping under the minimum. */
  absencesLeft: number;
  status: 'none' | 'ok' | 'close' | 'below';
}

/** How close (in percentage points) counts as "getting close" to the minimum. */
export const CLOSE_MARGIN = 5;

export function attendanceStats(
  occurrences: readonly ClassOccurrence[],
  logs: ReadonlyMap<string, ClassLog>,
  today: ISODate,
  minPct: number,
  /** The time now (Asia/Dhaka). Without it every class today counts as held. */
  now?: HM,
): AttendanceStats {
  // A class later today hasn't happened yet: it isn't held, and isn't waiting to be marked.
  const started = (o: ClassOccurrence) => o.date < today || (o.date === today && (now === undefined || o.start <= now));
  let present = 0;
  let absent = 0;
  let held = 0;
  for (const o of occurrences) {
    const s = logs.get(o.key)?.status;
    if (s === 'present') present++;
    else if (s === 'absent') absent++;
    if (started(o)) held++;
  }
  const marked = present + absent;
  const total = occurrences.length;
  const pct = marked ? (present / marked) * 100 : null;
  const allowed = Math.floor((total * (100 - minPct)) / 100);
  const absencesLeft = allowed - absent;
  let status: AttendanceStats['status'] = 'none';
  if (pct !== null) {
    // "Below" only once the allowed absences are used up: early in term one absence makes the percentage so far
    // low, but the minimum can still be met, so that reads as "getting close" instead.
    if (absencesLeft < 0) status = 'below';
    else if (pct < minPct + CLOSE_MARGIN || absencesLeft <= 1) status = 'close';
    else status = 'ok';
  }
  const unmarked = occurrences.filter((o) => started(o) && !logs.get(o.key)?.status).length;
  return { total, held, present, absent, unmarked, pct, absencesLeft, status };
}
