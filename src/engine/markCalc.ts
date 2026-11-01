/**
 * Pre-final marks: what a student has so far out of the continuous assessment, and what the final exam must bring
 * for each letter grade, by UIU's grade bands. Pure: no UI or storage imports.
 */
import { GRADES, type Letter } from './grades';
import type { MarkComponent } from './markSchemes';

export interface MarkEntry {
  componentId: string;
  /** Marks obtained, out of `outOf` (the teacher's scale, e.g. 17 out of 20); scaled to the component's weight. */
  got: number;
  outOf: number;
}

export interface MarkStanding {
  /** Weighted marks so far, out of `soFarOf`. */
  soFar: number;
  soFarOf: number;
  /** Weight of everything before the final; `soFarOf` < this while some marks are still to come. */
  continuousOf: number;
  finalOf: number;
  /** Final-exam marks (out of `finalOf`) needed per grade; 0 = secured already, above `finalOf` = out of reach. */
  needed: { letter: Letter; minMarks: number; final: number; reachable: boolean }[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Lowest total for each passing grade, from UIU's published bands ("86–89" → 86). */
export const GRADE_FLOORS = GRADES.filter((g) => g.letter !== 'F').map((g) => ({ letter: g.letter as Letter, min: Number.parseInt(g.marks, 10) }));

export function markStanding(components: readonly MarkComponent[], entries: readonly MarkEntry[]): MarkStanding {
  const byId = new Map(entries.map((e) => [e.componentId, e]));
  let soFar = 0;
  let soFarOf = 0;
  for (const c of components) {
    const e = byId.get(c.id);
    if (c.final || !e || !(e.outOf > 0)) continue;
    soFar += (Math.min(e.got, e.outOf) / e.outOf) * c.weight;
    soFarOf += c.weight;
  }
  const continuousOf = components.filter((c) => !c.final).reduce((n, c) => n + c.weight, 0);
  const finalOf = components.filter((c) => c.final).reduce((n, c) => n + c.weight, 0);
  // Marks still to come before the final count as zero: the figures only get easier as they arrive.
  const needed = GRADE_FLOORS.map(({ letter, min }) => {
    const final = Math.max(0, r1(min - soFar));
    return { letter, minMarks: min, final, reachable: final <= finalOf };
  });
  return { soFar: r1(soFar), soFarOf, continuousOf, finalOf, needed };
}
