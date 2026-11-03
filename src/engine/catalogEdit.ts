/**
 * Checks and differences for staff edits to the catalog (programmes and curricula) and to a programme's course lists.
 * Staff see the problems before saving and the differences before publishing. Pure: no UI or storage imports.
 */
import { allDepartments, codeKey, type Catalog, type CatalogCourse, type Department, type ProgrammeCourses } from './catalog';

const ID = /^[a-z0-9-]{2,30}$/;
const BATCH_ID = /^[a-z0-9-]{2,60}$/;
const SERIES = new Set(['undergraduate', 'graduate', 'pharmacy']);
const CODE = /^[A-Z]{2,6} ?\d{3,4}[A-Z]?$/;

const isNum = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

/** Problems that would stop the catalog working for students, in words a staff member can fix. Empty when fine. */
export function catalogProblems(c: Catalog): string[] {
  const out: string[] = [];
  if (!Array.isArray(c.schools) || c.schools.length === 0) return ['The catalog needs at least one school.'];
  const ids = new Set<string>();
  for (const s of c.schools) {
    if (!s.name?.trim()) out.push(`A school (${s.id || 'no id'}) has no name.`);
    for (const d of s.departments ?? []) {
      const name = d.name?.trim() || d.id;
      if (!ID.test(d.id ?? '')) out.push(`${name}: the id must be 2–30 lowercase letters, digits or dashes.`);
      if (ids.has(d.id)) out.push(`${name}: the id "${d.id}" is used twice.`);
      ids.add(d.id);
      if (!d.name?.trim()) out.push(`Programme ${d.id}: it needs a name.`);
      if (d.level !== 'undergraduate' && d.level !== 'graduate') out.push(`${name}: the level must be undergraduate or graduate.`);
      if (!SERIES.has(d.calendar)) out.push(`${name}: the calendar must be undergraduate, graduate or pharmacy.`);
      if (d.degreeCredits !== undefined && !isNum(d.degreeCredits, 1, 250)) out.push(`${name}: degree credits must be a number from 1 to 250.`);
      if (d.minCgpa !== undefined && !isNum(d.minCgpa, 0, 4)) out.push(`${name}: the minimum CGPA must be from 0 to 4.`);
      if (!d.curricula?.length) out.push(`${name}: it needs at least one curriculum batch.`);
      const cur = new Set<string>();
      for (const k of d.curricula ?? []) {
        if (!BATCH_ID.test(k.id ?? '') || cur.has(k.id)) out.push(`${name}: each curriculum batch needs its own id (lowercase letters, digits, dashes).`);
        cur.add(k.id);
        if (!k.name?.trim()) out.push(`${name}: a curriculum batch has no name.`);
        if (k.degreeCredits !== undefined && !isNum(k.degreeCredits, 1, 250)) out.push(`${name}, ${k.name}: degree credits must be a number from 1 to 250.`);
        if (k.source && !/^https?:\/\//.test(k.source)) out.push(`${name}, ${k.name}: the source must be a web link (http:// or https://).`);
      }
    }
  }
  return out;
}

/** Problems in one programme's course lists. `dept` is the programme as it stands in the same draft. */
export function courseFileProblems(file: ProgrammeCourses, dept: Department | undefined): string[] {
  const out: string[] = [];
  if (!dept) return [`There is no programme "${file.programme}" in this catalog.`];
  const batches = new Set(dept.curricula.map((c) => c.id));
  for (const cur of file.curricula) {
    const where = cur.name || cur.id;
    if (!batches.has(cur.id)) out.push(`${where}: this batch isn't in the programme's curriculum list.`);
    const seen = new Set<string>();
    for (const c of cur.courses) {
      const label = c.code || c.title || 'A course';
      if (!CODE.test(c.code?.trim() ?? '')) out.push(`${where}: "${label}" needs a course code like CSE 1110.`);
      if (seen.has(codeKey(c.code ?? ''))) out.push(`${where}: ${c.code} is listed twice.`);
      seen.add(codeKey(c.code ?? ''));
      if (!c.title?.trim()) out.push(`${where}: ${label} needs a title.`);
      if (c.kind !== 'theory' && c.kind !== 'lab') out.push(`${where}: ${label} must be theory or lab.`);
      if (c.credits !== undefined && !isNum(c.credits, 0, 12)) out.push(`${where}: ${label} credits must be from 0 to 12.`);
    }
  }
  return out;
}

export interface Change {
  kind: 'added' | 'removed' | 'changed';
  /** What changed, e.g. "Computer Science and Engineering" or "CSE 1110 Introduction to Computer Systems". */
  what: string;
  /** For 'changed': "degree credits 137 → 140". */
  detail?: string;
}

const FIELDS: [keyof Department, string][] = [
  ['name', 'name'],
  ['program', 'degree'],
  ['level', 'level'],
  ['calendar', 'calendar'],
  ['degreeCredits', 'degree credits'],
  ['minCgpa', 'minimum CGPA'],
];
const show = (v: unknown) => (v === undefined || v === null || v === '' ? 'none' : String(v));

/** What publishing this catalog would change for students, programme by programme. */
export function catalogChanges(before: Catalog, after: Catalog): Change[] {
  const old = new Map(allDepartments(before).map((d) => [d.id, d]));
  const now = new Map(allDepartments(after).map((d) => [d.id, d]));
  const out: Change[] = [];
  for (const [id, d] of now) {
    const o = old.get(id);
    if (!o) {
      out.push({ kind: 'added', what: d.name });
      continue;
    }
    const diffs = FIELDS.filter(([k]) => show(o[k]) !== show(d[k])).map(([k, label]) => `${label} ${show(o[k])} → ${show(d[k])}`);
    const oc = new Map(o.curricula.map((c) => [c.id, c]));
    for (const c of d.curricula) {
      const p = oc.get(c.id);
      if (!p) diffs.push(`new batch ${c.name}`);
      else if (show(p.name) !== show(c.name) || show(p.degreeCredits) !== show(c.degreeCredits)) diffs.push(`batch ${p.name}: ${show(p.degreeCredits)} → ${show(c.degreeCredits)} credits${p.name !== c.name ? `, renamed ${c.name}` : ''}`);
    }
    for (const c of o.curricula) if (!d.curricula.some((x) => x.id === c.id)) diffs.push(`batch ${c.name} removed`);
    if (diffs.length) out.push({ kind: 'changed', what: d.name, detail: diffs.join('; ') });
  }
  for (const [id, o] of old) if (!now.has(id)) out.push({ kind: 'removed', what: o.name });
  return out;
}

const COURSE_FIELDS: [keyof CatalogCourse, string][] = [
  ['title', 'title'],
  ['credits', 'credits'],
  ['kind', 'kind'],
  ['category', 'group'],
  ['prerequisites', 'prerequisites'],
];

/** What changes in one programme's course lists, batch by batch. */
export function courseChanges(before: ProgrammeCourses | undefined, after: ProgrammeCourses): Change[] {
  const out: Change[] = [];
  for (const cur of after.curricula) {
    const prev = before?.curricula.find((c) => c.id === cur.id);
    const old = new Map((prev?.courses ?? []).map((c) => [codeKey(c.code), c]));
    const seen = new Set<string>();
    for (const c of cur.courses) {
      const key = codeKey(c.code);
      seen.add(key);
      const o = old.get(key);
      const what = `${cur.name}: ${c.code} ${c.title}`;
      if (!o) out.push({ kind: 'added', what });
      else {
        const diffs = COURSE_FIELDS.filter(([k]) => show(o[k]) !== show(c[k])).map(([k, label]) => `${label} ${show(o[k])} → ${show(c[k])}`);
        if (diffs.length) out.push({ kind: 'changed', what, detail: diffs.join('; ') });
      }
    }
    for (const [key, o] of old) if (!seen.has(key)) out.push({ kind: 'removed', what: `${cur.name}: ${o.code} ${o.title}` });
  }
  return out;
}
