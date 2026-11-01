/**
 * Published UIU marks distributions, for the pre-final marks tracker. Pure data: no UI or storage imports.
 * Only departments that publish a split are listed, each with its source page (checked 1 Nov 2026). Everywhere
 * else the student copies the weights from their course outline, because UIU's grading policy lists the kinds
 * of assessment but not their weights, and teachers can set them per course.
 */
import type { CourseKind } from './types';

export interface MarkComponent {
  id: string;
  label: string;
  /** Percent of the course total. */
  weight: number;
  /** Marked after the term ends (the final exam): results come later, so it's not "so far". */
  final?: boolean;
}

export interface MarkScheme {
  /** Catalog programme ids the scheme applies to. */
  programmes: readonly string[];
  kind: CourseKind;
  components: readonly MarkComponent[];
  source: string;
}

const c = (id: string, label: string, weight: number, final = false): MarkComponent => ({ id, label, weight, ...(final ? { final } : {}) });

export const MARK_SCHEMES: readonly MarkScheme[] = [
  {
    programmes: ['ce'],
    kind: 'theory',
    components: [c('attendance', 'Class attendance', 5), c('assignment', 'Assignment', 5), c('ct', 'Class tests', 20), c('mid', 'Mid-term', 30), c('final', 'Final exam', 40, true)],
    source: 'https://ce.uiu.ac.bd/program/undergraduate/course-system/',
  },
  {
    programmes: ['ce'],
    kind: 'lab',
    components: [c('attendance', 'Class attendance', 5), c('viva', 'Class performance / viva', 20), c('report', 'Report', 25), c('mid', 'Mid-term', 20), c('final', 'Final exam', 30, true)],
    source: 'https://ce.uiu.ac.bd/program/undergraduate/course-system/',
  },
  {
    programmes: ['bge'],
    kind: 'theory',
    components: [c('attendance', 'Class attendance', 5), c('ct', 'Class tests', 20), c('assignment', 'Assignments', 5), c('mid', 'Mid-term', 30), c('final', 'Final exam', 40, true)],
    source: 'https://bge.uiu.ac.bd/ug-program/curriculum-structure/',
  },
  ...(
    [
      ['eds', 'https://eds.uiu.ac.bd/ug-program/course-plan/'],
      ['pharmacy', 'https://pharmacy.uiu.ac.bd/ug-program/course-plan/'],
      ['english', 'https://english.uiu.ac.bd/ug-program/course-plan/'],
    ] as const
  ).map(
    ([p, source]): MarkScheme => ({
      programmes: [p],
      kind: 'theory',
      components: [c('attendance', 'Class attendance and assignment', 10), c('ct', 'Class tests / quizzes / oral presentation', 10), c('mid', 'Mid-term', 30), c('final', 'Final exam', 50, true)],
      source,
    }),
  ),
];

/** Assessment kinds UIU's grading policy names, offered when the student sets up a course's split themselves. */
export const COMPONENT_SUGGESTIONS = ['Class attendance', 'Class participation', 'Class tests / quizzes', 'Assignment', 'Case study', 'Presentation', 'Mid-term', 'Final exam'];
export const POLICY_SOURCE = 'https://www.uiu.ac.bd/academics/grading-performance-evaluation/';

export function publishedScheme(programmeId: string | undefined, kind: CourseKind): MarkScheme | undefined {
  return MARK_SCHEMES.find((s) => programmeId && s.programmes.includes(programmeId) && s.kind === kind);
}
