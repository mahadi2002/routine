import { normalizeCode } from './schedule';
import type { Course } from './types';

const LAB_WORDS = /\b(laboratory|lab|sessional|practical)\b/g;

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(LAB_WORDS, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function splitCode(code: string): { prefix: string; num: number } | null {
  const m = /^([A-Z]+)(\d+)$/.exec(normalizeCode(code));
  return m ? { prefix: m[1]!, num: Number(m[2]) } : null;
}

/**
 * Suggest the theory course a lab belongs to ("Link to CSE 1111?").
 * Matches when the department prefix is the same and either the titles match
 * (ignoring "Laboratory"/"Lab") or the lab's number is the theory number + 1 with overlapping titles.
 */
export function suggestTheoryLink(
  lab: Pick<Course, 'code' | 'title' | 'kind'>,
  courses: readonly Course[],
): Course | undefined {
  if (lab.kind !== 'lab') return undefined;
  const lc = splitCode(lab.code);
  const lt = normalizeTitle(lab.title);
  const ltWords = new Set(lt.split(' ').filter(Boolean));
  let best: { c: Course; score: number } | undefined;
  for (const c of courses) {
    if (c.kind !== 'theory') continue;
    const tc = splitCode(c.code);
    if (lc && tc && lc.prefix !== tc.prefix) continue;
    const tt = normalizeTitle(c.title);
    const tWords = tt.split(' ').filter(Boolean);
    const shared = tWords.filter((w) => ltWords.has(w)).length;
    const overlap = tWords.length ? shared / Math.max(tWords.length, ltWords.size) : 0;
    const adjacent = !!(lc && tc && lc.num === tc.num + 1);
    let score = 0;
    if (tt && tt === lt) score = 3 + (adjacent ? 1 : 0);
    else if (adjacent && overlap >= 0.5) score = 2;
    if (score > (best?.score ?? 0)) best = { c, score };
  }
  return best?.c;
}

export interface CourseGroup<C extends Pick<Course, 'id' | 'kind' | 'linkedCourseId'>> {
  /** The theory course, or a lab with no theory course in the list. */
  main: C;
  /** Labs linked to `main`. */
  labs: C[];
}

/** Theory courses with their linked labs, in the given order; a lab whose theory course isn't listed stands alone. */
export function groupCourses<C extends Pick<Course, 'id' | 'kind' | 'linkedCourseId'>>(courses: readonly C[]): CourseGroup<C>[] {
  const ids = new Set(courses.map((c) => c.id));
  const labsOf = new Map<string, C[]>();
  for (const c of courses) {
    if (c.kind === 'lab' && c.linkedCourseId && ids.has(c.linkedCourseId)) {
      const list = labsOf.get(c.linkedCourseId) ?? [];
      list.push(c);
      labsOf.set(c.linkedCourseId, list);
    }
  }
  return courses
    .filter((c) => !(c.kind === 'lab' && c.linkedCourseId && ids.has(c.linkedCourseId)))
    .map((c) => ({ main: c, labs: labsOf.get(c.id) ?? [] }));
}
