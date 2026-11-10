import { Check, X } from 'lucide-react';
import { setAttendance } from '../db/repo';
import type { ClassOccurrence } from '../engine/types';
import { useData } from './data';
import { Icon } from './icons';

/** One-tap Present / Absent for a class; tapping the active one clears it. */
export function AttendanceButtons({ occurrence: o, label }: { occurrence: Pick<ClassOccurrence, 'key' | 'courseId' | 'date'>; label: string }) {
  const data = useData();
  const status = data.logs.get(o.key)?.status;
  const mark = (s: 'present' | 'absent') => void setAttendance(data.db, o.courseId, o.date, status === s ? undefined : s, o.key);
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-1">
      <button
        type="button"
        aria-pressed={status === 'present'}
        aria-label="Present"
        title="Present"
        onClick={() => mark('present')}
        className={`btn min-w-[var(--tap)] px-2 ${status === 'present' ? 'btn-primary' : ''}`}
      >
        <Icon icon={Check} />
      </button>
      <button
        type="button"
        aria-pressed={status === 'absent'}
        aria-label="Absent"
        title="Absent"
        onClick={() => mark('absent')}
        className={`btn min-w-[var(--tap)] px-2 ${status === 'absent' ? 'border-[var(--danger)] bg-[var(--danger)] text-white' : ''}`}
      >
        <Icon icon={X} />
      </button>
    </div>
  );
}
