import { createContext, use } from 'react';
import type { AgendaItem } from '../engine/agenda';
import type { Assessment, Course, CustomEvent, ISODate, Task } from '../engine/types';
import type { AssessmentPreset, CoursePreset } from './forms';

export type Modal =
  | { kind: 'course'; course?: Course; preset?: CoursePreset }
  | { kind: 'assessment'; assessment?: Assessment; preset?: AssessmentPreset }
  | { kind: 'event'; event?: CustomEvent; occurrenceDate?: ISODate; preset?: { date?: ISODate; courseId?: string } }
  | { kind: 'task'; task?: Task; occurrenceDate?: ISODate; preset?: { due?: ISODate; courseId?: string } }
  | { kind: 'new'; date?: ISODate }
  | { kind: 'importSlip' }
  | { kind: 'day'; date: ISODate };

export interface Actions {
  /** Show an item's details (side panel on desktop, sheet elsewhere). */
  open: (item: AgendaItem) => void;
  close: () => void;
  show: (m: Modal) => void;
}

export const ActionsCtx = createContext<Actions | null>(null);

export function useActions(): Actions {
  const a = use(ActionsCtx);
  if (!a) throw new Error('useActions outside provider');
  return a;
}
