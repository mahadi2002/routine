import calendarFile from '../../data/calendars/uiu-263.json';
import type { CalendarFile, CalendarVersion, Course, Session, Weekday } from './types';

export const UIU_263 = calendarFile as CalendarFile;
export const CAL: CalendarVersion = UIU_263.version;

let n = 0;
export const seqId = () => `id${++n}`;

export function course(partial: Partial<Course> & { days?: Weekday[]; sessions?: Session[] } = {}): Course {
  const { days, ...rest } = partial;
  const id = partial.id ?? `c-${days?.join('-') ?? 'x'}`;
  return {
    id,
    trimesterId: 'uiu-263',
    code: 'CSE 1111',
    title: 'Structured Programming Language',
    section: 'A',
    teacher: '',
    kind: 'theory',
    color: '#2563eb',
    attendanceMin: 80,
    sessions: days ? [{ id: `${id}-s1`, days, start: '08:30', end: '09:50', room: '301' }] : [],
    exceptions: [],
    createdAt: '',
    updatedAt: '',
    ...rest,
  };
}
