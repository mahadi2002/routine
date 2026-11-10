/**
 * Degree planning (update 7): the student's course record, a degree audit against their curriculum, next-term
 * options with prerequisites and credit load, standing warnings from UIU's probation policy and the maximum
 * duration, which retakes would raise the CGPA most, and a graduation checklist. Pure: no UI or storage imports.
 *
 * Policy sources: UIU Probation Policy (effective Spring 2025): CGPA 2.00 needed; below it, probation, at most three
 * notices in consecutive terms; on probation at least 6 credits a term; 60 credits (graduate: 15) decide which rules
 * apply. Minimum load 9 credits a term (graduate 6). Maximum duration 7 years (graduate 5). The 2.00 CGPA to graduate.
 */
import { codeKey, type CatalogCourse } from './catalog';
import { gradePoints, type Letter } from './grades';

/** One course the student has done, keyed in a CourseRecord by `codeKey(code)`. */
export interface RecordEntry {
  code: string;
  /** Missing for a course the student marked done without a grade: it counts as passed. */
  letter?: Letter;
  credits?: number;
  /** Term code it was taken in, e.g. '251'; a later term replaces an earlier one (a retake). */
  term?: string;
  /** Marked by the student on the degree page, rather than from a term check-in. */
  manual?: boolean;
}
export type CourseRecord = Record<string, RecordEntry>;

export const passed = (e: RecordEntry | undefined) => !!e && e.letter !== 'F';

/** Check-in grades (oldest first) and the student's own marks; the latest term wins, and a manual mark wins over both. */
export function mergeRecord(fromCheckins: readonly RecordEntry[], manual: CourseRecord): CourseRecord {
  const out: CourseRecord = {};
  for (const e of [...fromCheckins].sort((a, b) => (a.term ?? '').localeCompare(b.term ?? ''))) out[codeKey(e.code)] = e;
  for (const [k, e] of Object.entries(manual)) out[k] = { ...e, manual: true };
  return out;
}

const CODE = /\b([A-Z]{2,6})\s?(\d{3,4}[A-Z]?)\b/g;

/** Course codes in a prerequisite as printed ("CSE 2215, CSE 2216"), plus the wording when it says more than codes. */
export function parsePrerequisites(text: string | undefined): { codes: string[]; note?: string } {
  if (!text?.trim()) return { codes: [] };
  const codes = [...text.matchAll(CODE)].map((m) => `${m[1]} ${m[2]}`);
  const rest = text.replace(CODE, '').replace(/\b(and|or)\b|[,;&/+()\s]/gi, '');
  return { codes: [...new Set(codes)], note: rest ? text.trim() : undefined };
}

/**
 * The credits a curriculum group asks for, from its name: "(F) Core – Programming (13 credits)", "GED, 13 courses,
 * 38 cr". A subgroup's own figure is the last one: "Core Courses (65 credits) – Programming Compulsory (10 credits)" → 10.
 */
export function groupCredits(category: string | undefined): number | undefined {
  // "6 x 3 cr": six courses of three credits, 18 in all.
  const times = [...(category ?? '').matchAll(/(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:credits?|cr)\b/gi)].at(-1);
  if (times) return Number(times[1]) * Number(times[2]);
  const m =[...(category ?? '').matchAll(/(\d+(?:\.\d+)?)\s*(?:credits?|cr)\b/gi)].at(-1);
  return m ? Number(m[1]) : undefined;
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** How many courses a group asks for, from its name: "Elective (any one)", "Electives (any two)", "Choose either one". */
export function groupCourses(category: string | undefined): number | undefined {
  const m = /\bany\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(category ?? '');
  if (m) return NUMBER_WORDS[m[1]!.toLowerCase()] ?? Number(m[1]);
  return /\beither\s+one\b/i.test(category ?? '') ? 1 : undefined;
}

/** A pool to choose from (electives, options, a minor), when its name doesn't say how much of it is needed. */
const CHOICE = /elective|optional|\boption\b|minor|second major/i;

/** A group's requirement where its name doesn't give it: from the curriculum's published rules (data/uiu/requirements.json). */
export interface GroupRule {
  credits?: number;
  courses?: number;
}

export type AuditState = 'passed' | 'in_progress' | 'failed' | 'todo';

export interface AuditGroup {
  name: string;
  /** Credits the group asks for (its name or the curriculum's rules). */
  required?: number;
  /** Courses the group asks for ("any two"), when it counts courses rather than credits. 0: optional. */
  requiredCourses?: number;
  /** A pool to choose from whose share of the degree isn't published here: never counted as missing. */
  choice?: boolean;
  earned: number;
  inProgress: number;
  complete: boolean;
  rows: { course: CatalogCourse; state: AuditState; letter?: Letter }[];
}

export interface DegreeAudit {
  groups: AuditGroup[];
  /** Credits of curriculum courses passed. */
  earned: number;
  inProgress: number;
  /** Failed and not passed since (they need a retake). */
  failed: CatalogCourse[];
}

/**
 * Tracks that share one requirement: "(G) Elective (any five: 15 cr) – Software Engineering" and "… – AI and Data
 * Science" are one pool of 15 credits taken from any track, not 15 credits from each. Maps each track to the pool's
 * name (the part before the dash), when two or more tracks share it and only the shared part gives a figure.
 */
function sharedPools(names: readonly string[], rules: Readonly<Record<string, GroupRule>>): Map<string, string> {
  const byPrefix = new Map<string, Set<string>>();
  for (const n of names) {
    const i = n.indexOf(' – ');
    if (i < 0 || rules[n]) continue;
    const prefix = n.slice(0, i).trim();
    const part = n.slice(i + 3);
    if ((groupCredits(prefix) === undefined && groupCourses(prefix) === undefined) || groupCredits(part) !== undefined || groupCourses(part) !== undefined) continue;
    (byPrefix.get(prefix) ?? byPrefix.set(prefix, new Set()).get(prefix)!).add(n);
  }
  const out = new Map<string, string>();
  for (const [prefix, members] of byPrefix) if (members.size > 1) for (const m of members) out.set(m, prefix);
  return out;
}

/**
 * Where each curriculum course stands. `inProgress` holds `codeKey`s of this term's courses. A group needs what its
 * name says ("13 credits", "any two"), else what `rules` give for it; an elective pool with neither is a choice, not a
 * list of musts; any other group needs every course in it.
 */
export function degreeAudit(courses: readonly CatalogCourse[], record: CourseRecord, inProgress: ReadonlySet<string>, rules: Readonly<Record<string, GroupRule>> = {}): DegreeAudit {
  const groups = new Map<string, AuditGroup>();
  const failed: CatalogCourse[] = [];
  const pools = sharedPools(courses.map((c) => c.category?.trim() || 'Courses'), rules);
  for (const c of courses) {
    const own = c.category?.trim() || 'Courses';
    const name = pools.get(own) ?? own;
    let g = groups.get(name);
    if (!g) {
      const rule = rules[name];
      const required = rule?.credits ?? groupCredits(name);
      const requiredCourses = rule?.courses ?? (required === undefined ? groupCourses(name) : undefined);
      g = { name, required, requiredCourses, choice: required === undefined && requiredCourses === undefined && CHOICE.test(name), earned: 0, inProgress: 0, complete: false, rows: [] };
      groups.set(name, g);
    }
    const e = record[codeKey(c.code)];
    const credits = c.credits ?? e?.credits ?? 0;
    const state: AuditState = passed(e) ? 'passed' : inProgress.has(codeKey(c.code)) ? 'in_progress' : e ? 'failed' : 'todo';
    if (state === 'passed') g.earned += credits;
    if (state === 'in_progress') g.inProgress += credits;
    if (state === 'failed') failed.push(c);
    g.rows.push({ course: c, state, letter: e?.letter });
  }
  for (const g of groups.values()) {
    const passedCount = g.rows.filter((r) => r.state === 'passed').length;
    g.complete =
      g.required !== undefined ? g.earned >= g.required : g.requiredCourses !== undefined ? passedCount >= g.requiredCourses : g.choice ? true : g.rows.every((r) => r.state === 'passed');
  }
  const all = [...groups.values()];
  return { groups: all, earned: all.reduce((n, g) => n + g.earned, 0), inProgress: all.reduce((n, g) => n + g.inProgress, 0), failed };
}

export interface PlanOption {
  course: CatalogCourse;
  /** Prerequisite courses not yet passed (nor, when counted, being taken now). */
  missing: string[];
  /** Prerequisite wording beyond course codes ("≥119 credits completed"), to check by hand. */
  note?: string;
  /** Failed before: this would be a retake. */
  retake: boolean;
}

/**
 * Courses the student could take next term: not passed and not being taken now. Prerequisites being taken now count
 * as met when `countCurrent` (the usual case when planning before results are out).
 */
export function nextTermOptions(courses: readonly CatalogCourse[], record: CourseRecord, inProgress: ReadonlySet<string>, countCurrent = true): PlanOption[] {
  const met = (code: string) => passed(record[codeKey(code)]) || (countCurrent && inProgress.has(codeKey(code)));
  return courses
    .filter((c) => !passed(record[codeKey(c.code)]) && !inProgress.has(codeKey(c.code)))
    .map((c) => {
      const p = parsePrerequisites(c.prerequisites);
      return { course: c, missing: p.codes.filter((x) => !met(x)), note: p.note, retake: !!record[codeKey(c.code)] };
    });
}

export type Level = 'undergraduate' | 'graduate';

/** The fewest credits UIU allows in a term: 9 (graduate 6); 6 for an undergraduate on probation. */
export function minimumLoad(level: Level, onProbation: boolean): number {
  return level === 'graduate' || onProbation ? 6 : 9;
}

/** A problem with a planned load, or null when it's fine. */
export function loadProblem(credits: number, level: Level, onProbation: boolean): string | null {
  const min = minimumLoad(level, onProbation);
  if (credits < min) return `UIU asks for at least ${min} credits a term${onProbation ? ' while on probation' : ''}. This plan has ${credits}.`;
  return null;
}

export interface StandingAlert {
  tone: 'danger' | 'warn';
  title: string;
  text: string;
}

/** Warnings from the CGPA (probation) and the time left (maximum duration). */
export function standingAlerts(input: {
  cgpa?: number;
  earned: number;
  level: Level;
  /** Terms since the intake, this one included. */
  termsUsed?: number;
  maxTerms: number;
  remainingCredits?: number;
  termWord: 'trimester' | 'semester';
}): StandingAlert[] {
  const out: StandingAlert[] = [];
  const { cgpa, earned, level } = input;
  const cutoff = level === 'graduate' ? 15 : 60;
  if (cgpa !== undefined && cgpa < 2) {
    out.push({
      tone: 'danger',
      title: 'Your CGPA is below 2.00',
      text:
        `Under UIU’s probation policy that means academic probation. You get up to three ${input.termWord}s in a row to bring your CGPA to 2.00, ` +
        `and a ${input.termWord} GPA under 2.00 while on probation can lead to dismissal` +
        (earned >= cutoff ? ` (with ${cutoff}+ credits, the department may refer you to the Academic and Admin Committee).` : '.') +
        ` Register at least ${minimumLoad(level, true)} credits, attend the improvement programmes, and talk to your advisor. Retaking low grades helps most.`,
    });
  } else if (cgpa !== undefined && cgpa < 2.25) {
    out.push({ tone: 'warn', title: 'Your CGPA is close to 2.00', text: 'Below 2.00, UIU places you on probation. A retake of a low grade can give you room.' });
  }
  if (input.termsUsed !== undefined) {
    const left = input.maxTerms - input.termsUsed;
    const years = level === 'graduate' ? 5 : 7;
    const credits = input.remainingCredits ? ` for ${input.remainingCredits} credits` : '';
    if (left < 0) out.push({ tone: 'danger', title: `Past the ${years}-year limit`, text: `UIU allows ${years} years to finish this degree. Talk to your department about your options.` });
    else if (left <= 3 && (input.remainingCredits ?? 1) > 0)
      out.push({ tone: 'warn', title: `${left} ${input.termWord}${left === 1 ? '' : 's'} left of the ${years}-year limit`, text: `After this one, you have ${left} ${input.termWord}${left === 1 ? '' : 's'}${credits}. Plan your remaining courses with your advisor.` });
  }
  return out;
}

export interface RetakeGain {
  code: string;
  title: string;
  from: Letter;
  credits: number;
  /** The CGPA if retaken with the target grade, assuming it replaces the earlier grade. */
  cgpa: number;
  gain: number;
}

/** Which retakes would raise the CGPA most, assuming the new grade replaces the old one (check how UIU counts it). */
export function retakeGains(entries: readonly (RecordEntry & { title?: string })[], cgpa: number, gradedCredits: number, target: Letter): RetakeGain[] {
  if (!gradedCredits) return [];
  return entries
    .filter((e): e is RecordEntry & { title?: string; letter: Letter; credits: number } => !!e.letter && !!e.credits && gradePoints(target) > gradePoints(e.letter))
    .map((e) => {
      const next = (cgpa * gradedCredits + e.credits * (gradePoints(target) - gradePoints(e.letter))) / gradedCredits;
      const rounded = Math.round(next * 100) / 100;
      return { code: e.code, title: e.title ?? '', from: e.letter, credits: e.credits, cgpa: rounded, gain: Math.round((rounded - cgpa) * 100) / 100 };
    })
    .sort((a, b) => b.gain - a.gain || a.code.localeCompare(b.code));
}

export interface CheckItem {
  label: string;
  /** null: can't be told from the app; ask the university. */
  done: boolean | null;
  detail: string;
}

// A course "project" (Final Year Design Project, Capstone Project) but not a course *about* projects (Project Management).
const CAPSTONE = /internship|thesis|capstone|fydp|monograph|practicum|\bproject\b(?!\s+(?:management|planning|analysis|appraisal))/i;

export const isCapstone = (title: string) => CAPSTONE.test(title);

/** A capstone's name without its part: "Final Year Design Project – II" and "… (Part B)" both give "final year design project". */
const capstoneTrack = (title: string) =>
  title
    .toLowerCase()
    .trim()
    .replace(/(?:\s*[-–:]\s*|\s*[([]\s*|\s+)(?:part\s*)?(?:[ivx]+|\d+|[a-c])\s*[)\]]?$/i, '');

/** What graduating needs, ticked where the app can tell. */
export function graduationChecklist(input: { audit: DegreeAudit; earned: number; degreeCredits?: number; cgpa?: number; minCgpa: number }): CheckItem[] {
  const { audit, earned, degreeCredits, cgpa, minCgpa } = input;
  const open = audit.groups.filter((g) => !g.complete);
  const capstone = audit.groups.flatMap((g) => g.rows).filter((r) => isCapstone(r.course.title));
  return [
    {
      label: 'Credits',
      done: degreeCredits ? earned >= degreeCredits : null,
      detail: degreeCredits ? `${earned} of ${degreeCredits} credits` : 'The programme’s total isn’t known here; check your curriculum.',
    },
    { label: `CGPA ${minCgpa.toFixed(2)} or more`, done: cgpa === undefined ? null : cgpa >= minCgpa, detail: cgpa === undefined ? 'Enter your grades to see it.' : `Now ${cgpa.toFixed(2)}` },
    { label: 'Every requirement group', done: open.length === 0, detail: open.length ? `Still open: ${open.map((g) => g.name).join('; ')}` : 'All complete' },
    { label: 'No failed course left', done: audit.failed.length === 0, detail: audit.failed.length ? `Retake: ${audit.failed.map((c) => c.code).join(', ')}` : 'None' },
    ...(capstone.length
      ? [
          (() => {
            // One way through (an internship, a thesis or a project) is enough, but a project in parts needs every part.
            const tracks = new Map<string, typeof capstone>();
            for (const r of capstone) tracks.set(capstoneTrack(r.course.title), [...(tracks.get(capstoneTrack(r.course.title)) ?? []), r]);
            const ways = [...tracks.values()];
            return {
              label: 'Internship, project or thesis',
              done: ways.some((parts) => parts.every((r) => r.state === 'passed')),
              detail: ways.map((parts) => parts.map((r) => r.course.code).join(' + ')).join(' or '),
            };
          })(),
        ]
      : []),
    { label: 'Clearance and degree application', done: null, detail: 'Ask the Registrar’s office for the steps and dates in your last term.' },
  ];
}
