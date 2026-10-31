import type { ProgrammeCourses } from '../engine/catalog';

// One chunk per programme: a student downloads only their own programme's course lists.
const files = import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/*.json', { import: 'default' });
const cache = new Map<string, Promise<ProgrammeCourses | undefined>>();

/** The course lists of a programme in the catalog, or undefined for an unknown programme. */
export function loadProgrammeCourses(programmeId: string): Promise<ProgrammeCourses | undefined> {
  let hit = cache.get(programmeId);
  if (!hit) {
    const load = files[`../../data/uiu/courses/${programmeId}.json`];
    hit = load ? load() : Promise.resolve(undefined);
    cache.set(programmeId, hit);
  }
  return hit;
}
