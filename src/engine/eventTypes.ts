import type { CourseKind, EventTypeId, EventTypeStyle, Weekday } from './types';

/** Default event-type styles (PLAN.md "Colours and icons"). Users can change colour and icon. */
export const DEFAULT_EVENT_TYPES: readonly EventTypeStyle[] = [
  { id: 'class', label: 'Class', icon: '🏫', color: '#64748b' },
  { id: 'ct', label: 'CT', icon: '📝', color: '#dc2626' },
  { id: 'assignment', label: 'Assignment', icon: '📄', color: '#2563eb' },
  { id: 'presentation', label: 'Presentation', icon: '📊', color: '#9333ea' },
  { id: 'project', label: 'Project update', icon: '🔄', color: '#0891b2' },
  { id: 'mid', label: 'Mid', icon: '🎯', color: '#ea580c' },
  { id: 'final', label: 'Final', icon: '🏁', color: '#be123c' },
  { id: 'labtask', label: 'Lab task / report', icon: '🧪', color: '#16a34a' },
  { id: 'labexam', label: 'Lab exam / viva', icon: '🔬', color: '#a16207' },
  { id: 'task', label: 'Task', icon: '✅', color: '#4f46e5' },
  { id: 'custom', label: 'Custom event', icon: '📌', color: '#db2777' },
];

/** Assessment types offered per course kind. A lab's "Lab final" uses the Final type. */
export const ASSESSMENT_TYPES: Record<CourseKind, readonly EventTypeId[]> = {
  theory: ['ct', 'assignment', 'presentation', 'mid', 'final'],
  lab: ['labtask', 'project', 'labexam', 'final'],
};

export const EXAM_TYPES: ReadonlySet<EventTypeId> = new Set(['ct', 'mid', 'final', 'labexam']);

export function assessmentLabel(type: EventTypeId, kind: CourseKind, styles: readonly EventTypeStyle[]): string {
  if (type === 'final' && kind === 'lab') return 'Lab final';
  return styles.find((s) => s.id === type)?.label ?? type;
}

export interface DayShortcut {
  label: string;
  days: Weekday[];
}

/** Repeat shortcuts that suit Bangladesh's Saturday–Thursday week. */
export const DAY_SHORTCUTS: readonly DayShortcut[] = [
  { label: 'Sat + Tue', days: ['SAT', 'TUE'] },
  { label: 'Sun + Wed', days: ['SUN', 'WED'] },
  { label: 'Mon + Thu', days: ['MON', 'THU'] },
  { label: 'Sat – Thu', days: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'] },
];
