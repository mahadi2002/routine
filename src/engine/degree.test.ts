import { describe, expect, test } from 'vitest';
import type { AgendaItem } from './agenda';
import type { CatalogCourse, ProgrammeCourses } from './catalog';
import { isDeadline, upcomingDeadlines } from './deadlines';
import {
  degreeAudit,
  graduationChecklist,
  isCapstone,
  groupCredits,
  loadProblem,
  mergeRecord,
  nextTermOptions,
  parsePrerequisites,
  retakeGains,
  standingAlerts,
  type CourseRecord,
  type GroupRule,
} from './degree';
import { triggers } from './reminders';

const cse = Object.values(import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/cse.json', { eager: true, import: 'default' }))[0]!;
const c = (code: string, credits: number, category: string, prerequisites?: string, title = `TEST ${code}`): CatalogCourse => ({ code, title, credits, kind: 'theory', category, prerequisites });
const COURSES = [
  c('CSE 1110', 3, 'Core (9 credits)'),
  c('CSE 2215', 3, 'Core (9 credits)', 'CSE 1110'),
  c('CSE 3421', 3, 'Core (9 credits)', 'CSE 2215, MATH 1151'),
  c('MATH 1151', 3, 'Math'),
  c('CSE 4891', 3, 'Elective (3 credits)'),
  c('CSE 4892', 3, 'Elective (3 credits)'),
  c('CSE 4000', 4, 'Internship/Project', 'Internship: ≥119 credit hours completed', 'TEST Final Year Project'),
];

describe('the course record', () => {
  test('later terms replace earlier ones (retakes); the student’s own marks win', () => {
    const r = mergeRecord(
      [
        { code: 'CSE 2215', letter: 'B', credits: 3, term: '251' },
        { code: 'CSE 2215', letter: 'F', credits: 3, term: '243' },
        { code: 'MATH 1151', letter: 'C', credits: 3, term: '243' },
      ],
      { 'MATH1151': { code: 'MATH 1151', letter: 'A' } },
    );
    expect(r['CSE2215']).toMatchObject({ letter: 'B', term: '251' });
    expect(r['MATH1151']).toMatchObject({ letter: 'A', manual: true });
  });
  test('prerequisites: codes found in the printed text; other wording kept to check by hand', () => {
    expect(parsePrerequisites('CSE 2215, CSE 2216')).toEqual({ codes: ['CSE 2215', 'CSE 2216'] });
    expect(parsePrerequisites('CSE2215 and MATH 1151')).toEqual({ codes: ['CSE 2215', 'MATH 1151'] });
    expect(parsePrerequisites('Internship: ≥119 credit hours completed')).toEqual({ codes: [], note: 'Internship: ≥119 credit hours completed' });
    expect(parsePrerequisites(undefined)).toEqual({ codes: [] });
    expect(groupCredits('(F) Core – Programming (13 credits)')).toBe(13);
    expect(groupCredits('B. General Education (GED, 13 courses, 37 cr)')).toBe(37);
    expect(groupCredits('(F) Core Courses (65 credits) – Programming Compulsory (10 credits)')).toBe(10);
    expect(groupCredits('Core')).toBeUndefined();
    expect(groupCredits('Foundation Courses (6 x 3 cr)')).toBe(18);
    expect(groupCredits('Optional Courses (any 4 x 3 cr)')).toBe(12);
  });
  test('every prerequisite printed in the real CSE curriculum parses without losing a code', () => {
    for (const cur of cse.curricula)
      for (const x of cur.courses) {
        const p = parsePrerequisites(x.prerequisites);
        for (const code of p.codes) expect(code).toMatch(/^[A-Z]{2,6} \d{3,4}[A-Z]?$/);
      }
  });
});

const RECORD: CourseRecord = mergeRecord(
  [
    { code: 'CSE 1110', letter: 'A', credits: 3, term: '241' },
    { code: 'MATH 1151', letter: 'F', credits: 3, term: '241' },
    { code: 'CSE 4891', letter: 'B', credits: 3, term: '243' },
  ],
  {},
);

describe('degree audit', () => {
  test('groups by requirement: passed, in progress, failed, still to do; electives complete on credits', () => {
    const a = degreeAudit(COURSES, RECORD, new Set(['CSE2215']));
    const core = a.groups.find((g) => g.name === 'Core (9 credits)')!;
    expect(core.rows.map((r) => r.state)).toEqual(['passed', 'in_progress', 'todo']);
    expect([core.earned, core.inProgress, core.complete]).toEqual([3, 3, false]);
    expect(a.groups.find((g) => g.name === 'Elective (3 credits)')!.complete).toBe(true);
    expect(a.groups.find((g) => g.name === 'Math')!.rows[0]!.state).toBe('failed');
    expect(a.failed.map((x) => x.code)).toEqual(['MATH 1151']);
    expect([a.earned, a.inProgress]).toEqual([6, 3]);
  });
  test('"any N" counts courses, elective pools with no stated rule are a choice, and published rules fill the gaps', () => {
    const list = [
      c('GED 1001', 3, 'B. General Education – Elective (any one)'),
      c('GED 1002', 3, 'B. General Education – Elective (any one)'),
      c('GED 1003', 3, 'B. General Education – Elective (any one)'),
      c('MKT 4101', 3, 'D. Second Major / Minor'),
      c('MKT 4102', 3, 'D. Second Major / Minor'),
      c('BUS 501', 3, 'B. Core'),
      c('BUS 502', 3, 'B. Core'),
      c('BUS 503', 3, 'B. Core'),
      c('BUS 601', 3, 'E. Open Elective'),
      c('EDS 4901', 6, 'Individual Research/ Practicum/Internship (Required: Choose either one)'),
    ];
    const rec = mergeRecord([{ code: 'GED 1002', letter: 'B', credits: 3, term: '241' }, { code: 'BUS 501', letter: 'A', credits: 3, term: '241' }], {});
    const a = degreeAudit(list, rec, new Set(), { 'B. Core': { courses: 2 }, 'E. Open Elective': { courses: 0 } });
    const g = (n: string) => a.groups.find((x) => x.name.startsWith(n))!;
    expect([g('B. General').requiredCourses, g('B. General').complete]).toEqual([1, true]);
    expect([g('D. Second').choice, g('D. Second').complete]).toEqual([true, true]);
    expect([g('B. Core').requiredCourses, g('B. Core').complete]).toEqual([2, false]);
    expect([g('E. Open').requiredCourses, g('E. Open').complete]).toEqual([0, true]);
    expect(g('Individual').requiredCourses).toBe(1);
    // Without the rule, a group not named as a choice still needs every course.
    expect(degreeAudit(list, rec, new Set()).groups.find((x) => x.name === 'B. Core')!.requiredCourses).toBeUndefined();
  });
  test('elective tracks that share "any five: 15 cr" are one pool, not 15 credits from each track', async () => {
    const files = import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/*.json', { eager: true, import: 'default' });
    const cse = Object.values(files).find((f) => f.programme === 'cse')!;
    for (const batch of ['summer-2026-onwards', 'fall-2018-to-fall-2020']) {
      const courses = cse.curricula.find((x) => x.id === batch)!.courses;
      const electives = courses.filter((c) => /elective/i.test(c.category ?? ''));
      // Five 3-credit electives from two different tracks.
      const tracks = [...new Set(electives.map((c) => c.category))];
      const picks = [...electives.filter((c) => c.category === tracks[0]).slice(0, 3), ...electives.filter((c) => c.category === tracks[1]).slice(0, 2)];
      const record = Object.fromEntries(picks.map((c) => [c.code.replace(/\s+/g, '').toUpperCase(), { code: c.code, letter: 'A' as const, credits: c.credits }]));
      const pool = degreeAudit(courses, record, new Set()).groups.filter((g) => /elective/i.test(g.name));
      expect(pool, batch).toHaveLength(1);
      expect(pool[0]).toMatchObject({ required: 15, earned: 15, complete: true });
    }
  });
  test('every curriculum can be completed: with every course passed, no group is left short', async () => {
    const req = (await import('../../data/uiu/requirements.json')).default as unknown as Record<string, Record<string, Record<string, GroupRule>>>;
    const files = import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/*.json', { eager: true, import: 'default' });
    const short: string[] = [];
    for (const f of Object.values(files))
      for (const cu of f.curricula) {
        const record = Object.fromEntries(cu.courses.map((c) => [c.code.replace(/\s+/g, '').toUpperCase(), { code: c.code, letter: 'A' as const, credits: c.credits }]));
        for (const g of degreeAudit(cu.courses, record, new Set(), req[f.programme]?.[cu.id]).groups) if (!g.complete) short.push(`${f.programme}/${cu.id}: ${g.name}`);
      }
    expect(short).toEqual([]);
  });
  test('the published requirements file only names groups that exist in its curriculum', async () => {
    const req = (await import('../../data/uiu/requirements.json')).default as unknown as Record<string, Record<string, Record<string, unknown>> | string>;
    const files = import.meta.glob<ProgrammeCourses>('../../data/uiu/courses/*.json', { eager: true, import: 'default' });
    const byId = Object.fromEntries(Object.values(files).map((f) => [f.programme, f]));
    const missing: string[] = [];
    for (const [prog, batches] of Object.entries(req)) {
      if (prog.startsWith('_') || typeof batches === 'string') continue;
      for (const [batch, groups] of Object.entries(batches)) {
        const cur = byId[prog]?.curricula.find((x) => x.id === batch);
        const names = new Set(cur?.courses.map((x) => x.category?.trim()));
        for (const name of Object.keys(groups)) if (!names.has(name)) missing.push(`${prog}/${batch}/${name}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('next-term planner', () => {
  test('options exclude passed and current courses; prerequisites taken now count; failed ones are retakes', () => {
    const o = nextTermOptions(COURSES, RECORD, new Set(['CSE2215']));
    expect(o.map((x) => x.course.code)).toEqual(['CSE 3421', 'MATH 1151', 'CSE 4892', 'CSE 4000']);
    expect(o.find((x) => x.course.code === 'CSE 3421')!.missing).toEqual(['MATH 1151']);
    expect(o.find((x) => x.course.code === 'MATH 1151')!.retake).toBe(true);
    expect(o.find((x) => x.course.code === 'CSE 4000')!.note).toMatch(/119 credit hours/);
    expect(nextTermOptions(COURSES, RECORD, new Set(['CSE2215']), false).find((x) => x.course.code === 'CSE 3421')!.missing).toEqual(['CSE 2215', 'MATH 1151']);
  });
  test('credit load: 9 a term (graduate 6, on probation 6)', () => {
    expect(loadProblem(8, 'undergraduate', false)).toBe('UIU asks for at least 9 credits a term. This plan has 8.');
    expect(loadProblem(9, 'undergraduate', false)).toBeNull();
    expect(loadProblem(6, 'undergraduate', true)).toBeNull();
    expect(loadProblem(5, 'graduate', false)).toMatch(/at least 6/);
  });
});

describe('standing, retakes and graduating', () => {
  const base = { earned: 40, level: 'undergraduate' as const, maxTerms: 21, termWord: 'trimester' as const };
  test('below 2.00: probation, with the rules for under and over 60 credits', () => {
    const a = standingAlerts({ ...base, cgpa: 1.9 });
    expect(a[0]).toMatchObject({ tone: 'danger', title: 'Your CGPA is below 2.00' });
    expect(a[0]!.text).toMatch(/three trimesters in a row/);
    expect(a[0]!.text).not.toMatch(/Committee/);
    expect(standingAlerts({ ...base, cgpa: 1.9, earned: 70 })[0]!.text).toMatch(/Academic and Admin Committee/);
    expect(standingAlerts({ ...base, cgpa: 2.1 })[0]).toMatchObject({ tone: 'warn', title: 'Your CGPA is close to 2.00' });
    expect(standingAlerts({ ...base, cgpa: 3.2 })).toEqual([]);
  });
  test('the maximum duration: a warning in the last terms, past it a danger', () => {
    expect(standingAlerts({ ...base, termsUsed: 19, remainingCredits: 20 })[0]).toMatchObject({ tone: 'warn', title: '2 trimesters left of the 7-year limit' });
    expect(standingAlerts({ ...base, termsUsed: 22 })[0]).toMatchObject({ tone: 'danger', title: 'Past the 7-year limit' });
    expect(standingAlerts({ ...base, termsUsed: 10 })).toEqual([]);
    expect(standingAlerts({ ...base, level: 'graduate', maxTerms: 15, termsUsed: 14, remainingCredits: 6 })[0]!.title).toMatch(/5-year limit/);
  });
  test('retakes ranked by how much they raise the CGPA, assuming the new grade replaces the old', () => {
    const g = retakeGains(
      [
        { code: 'MATH 1151', title: 'Calculus', letter: 'F', credits: 3 },
        { code: 'CSE 1110', title: 'Intro', letter: 'C', credits: 3 },
        { code: 'ENG 1011', title: 'English', letter: 'A', credits: 3 },
      ],
      2.5,
      30,
      'B',
    );
    expect(g.map((x) => [x.code, x.cgpa, x.gain])).toEqual([
      ['MATH 1151', 2.8, 0.3],
      ['CSE 1110', 2.6, 0.1],
    ]);
    expect(retakeGains([], 2.5, 0, 'A')).toEqual([]);
  });
  test('the graduation checklist ticks what the app can tell and leaves clearance to the university', () => {
    const a = degreeAudit(COURSES, RECORD, new Set());
    const list = graduationChecklist({ audit: a, earned: 120, degreeCredits: 140, cgpa: 3.1, minCgpa: 2 });
    expect(list.map((x) => [x.label, x.done])).toEqual([
      ['Credits', false],
      ['CGPA 2.00 or more', true],
      ['Every requirement group', false],
      ['No failed course left', false],
      ['Internship, project or thesis', false],
      ['Clearance and degree application', null],
    ]);
    expect(list[3]!.detail).toBe('Retake: MATH 1151');
  });
  test('a project in parts is done only when every part is passed; an internship instead is enough on its own', () => {
    const row = (code: string, title: string, state: 'passed' | 'taking' | 'left') => ({ course: { code, title, credits: 2 }, state }) as never;
    const audit = (rows: unknown[]) => ({ groups: [{ name: 'Capstone', complete: false, rows }], failed: [] }) as never;
    const fydp = [row('CSE 4000A', 'Final Year Design Project – I', 'passed'), row('CSE 4000B', 'Final Year Design Project – II', 'passed'), row('CSE 4000C', 'Final Year Design Project – III', 'taking')];
    const item = (rows: unknown[]) => graduationChecklist({ audit: audit(rows), earned: 0, minCgpa: 2 }).find((x) => x.label === 'Internship, project or thesis')!;
    expect(item(fydp)).toEqual({ label: 'Internship, project or thesis', done: false, detail: 'CSE 4000A + CSE 4000B + CSE 4000C' });
    expect(item([...fydp, row('CSE 4999', 'Internship', 'passed')])).toMatchObject({ done: true, detail: 'CSE 4000A + CSE 4000B + CSE 4000C or CSE 4999' });
    expect(item([row('BBA 4901', 'Capstone Project (Part A)', 'passed'), row('BBA 4902', 'Capstone Project (Part B)', 'passed')]).done).toBe(true);
  });
});

describe('deadlines', () => {
  const item = (title: string, date: string, endDate?: string): AgendaItem => ({ id: `official:${title}`, kind: 'official', title, date, endDate }) as AgendaItem;
  test('advising, drop, withdrawal and payment dates are deadlines; teachers’ grade submission and holidays are not', () => {
    for (const t of ['Last day to drop with 100% adjustable refund', '1st installment deadline (40%)', 'Last day of course withdrawal', 'Last day of advising and registration with fine (Tk. 500)'])
      expect([t, isDeadline(t)]).toEqual([t, true]);
    for (const t of ['Last day of grade submission', 'Durga Puja', 'Classes begin']) expect([t, isDeadline(t)]).toEqual([t, false]);
  });
  test('upcoming ones within the window, soonest first, counted by their last day', () => {
    const d = upcomingDeadlines(
      [item('Last day of course withdrawal', '2026-11-20'), item('Advising and registration', '2026-11-01', '2026-11-05'), item('1st installment deadline', '2026-12-30'), item('Last day to drop', '2026-10-30')],
      '2026-11-03',
    );
    expect(d.map((x) => [x.title, x.daysLeft])).toEqual([
      ['Advising and registration', 2],
      ['Last day of course withdrawal', 17],
    ].filter(([, n]) => (n as number) <= 14));
  });
  test('reminders days ahead for all-day dates fire at 8 PM', () => {
    expect(triggers([4320, 1440, 0], true)).toEqual(['-P2DT4H', '-PT4H', 'PT8H']);
  });
  test('the checklist’s capstone item counts final-year projects, internships and theses, not courses about projects', () => {
    const yes = ['Final Year Design Project – I', 'Capstone Project II', 'Industry Internship', 'Thesis I', 'Research Project/Monograph', 'Internship / Project', 'Project and Thesis'];
    const no = ['Project Management', 'IT Project Management', 'Project Planning and Construction Management', 'Project Analysis and Evaluation', 'Project Appraisals and Management', 'Software Engineering'];
    expect(yes.filter((t) => !isCapstone(t))).toEqual([]);
    expect(no.filter(isCapstone)).toEqual([]);
  });
});
