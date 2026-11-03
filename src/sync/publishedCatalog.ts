import type { SupabaseClient } from '@supabase/supabase-js';
import { findDepartment, type Catalog, type ProgrammeCourses } from '../engine/catalog';
import { catalogProblems, courseFileProblems } from '../engine/catalogEdit';
import { setCourseOverrides } from '../db/courses';
import { publishedCourseFiles } from './staffAdmin';

/**
 * The catalog staff published (update 5) replaces the copy bundled with the app. The newest published version is
 * kept on the device and applied at start-up, before anything renders, so a change reaches students the next time
 * they open the app; the bundled copy stays the fallback when nothing was published or the saved one doesn't check out.
 */
const KEY = 'routine-published-catalog';

interface Saved {
  version: number;
  content: Catalog;
  courses: Record<string, ProgrammeCourses>;
}

function read(): Saved | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as Saved) : null;
  } catch {
    return null;
  }
}

/** Applies the saved published catalog to `target` (the app's CATALOG object) in place. The version applied, or null. */
export function applyPublishedCatalog(target: Catalog): number | null {
  const saved = read();
  if (!saved || catalogProblems(saved.content).length) return null;
  const courses = Object.values(saved.courses).filter((f) => courseFileProblems(f, findDepartment(saved.content, f.programme)).length === 0);
  target.source = saved.content.source;
  target.schools = saved.content.schools;
  setCourseOverrides(new Map(courses.map((f) => [f.programme, f])));
  return saved.version;
}

/** Fetches the newest published catalog when it differs from the saved one. True when a newer one was saved. */
export async function refreshPublishedCatalog(c: SupabaseClient): Promise<boolean> {
  const { data, error } = await c.from('catalog_versions').select('version, content').eq('status', 'published').order('version', { ascending: false }).limit(1).maybeSingle();
  if (error) return false;
  const saved = read();
  try {
    if (!data) {
      if (saved) localStorage.removeItem(KEY);
      return false;
    }
    const row = data as { version: number; content: Catalog };
    if (saved?.version === row.version) return false;
    const files = await publishedCourseFiles(c);
    const next: Saved = { version: row.version, content: row.content, courses: Object.fromEntries([...files].map(([id, f]) => [id, f.file])) };
    localStorage.setItem(KEY, JSON.stringify(next));
    return true;
  } catch {
    // Storage full or blocked: the bundled copy keeps working.
    return false;
  }
}
