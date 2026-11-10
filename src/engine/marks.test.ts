import { describe, expect, test } from 'vitest';
import { attendanceMarksShare, letterFor, marksStanding, normalizeMarks, type CourseMarks } from './marks';

const s = (id: string, got: number, outOf: number) => ({ id, got, outOf });

const course: CourseMarks = {
  parts: [
    { id: 'ct', label: 'Class tests', weight: 20, kind: 'best', countBest: 2, scores: [s('ct1', 12, 20), s('ct2', 18, 20), s('ct3', 15, 20)] },
    { id: 'as', label: 'Assignments', weight: 5, kind: 'best', countBest: 2, scores: [s('a1', 5, 5)] },
    { id: 'att', label: 'Attendance', weight: 5, kind: 'attendance', scores: [], attendance: { mode: 'bands', source: 'app', bands: [{ minPercent: 90, marksPercent: 100 }, { minPercent: 80, marksPercent: 60 }] } },
    { id: 'mid', label: 'Mid-term', weight: 30, kind: 'exam', scores: [s('m', 21, 30)] },
    { id: 'fin', label: 'Final exam', weight: 40, kind: 'exam', final: true, scores: [] },
  ],
};

describe('marks with the student’s own rules', () => {
  test('best-of groups count the best N; a missing one counts as zero but only half the part is marked', () => {
    const st = marksStanding(course, 85);
    const ct = st.parts.find((p) => p.id === 'ct')!;
    // Best two of 12, 18, 15 → 18 and 15 → (0.9 + 0.75) / 2 × 20 = 16.5.
    expect(ct.secured).toBeCloseTo(16.5);
    expect(ct.counted).toEqual(['ct2', 'ct3']);
    const as = st.parts.find((p) => p.id === 'as')!;
    expect(as.secured).toBeCloseTo(2.5);
    expect(as.graded).toBeCloseTo(2.5);
  });
  test('when every score counts, the ones still to come count as zero instead of the part looking finished', () => {
    const all = marksStanding({ parts: [{ id: 'q', label: 'Quizzes', weight: 20, kind: 'best', expected: 4, scores: [s('q1', 10, 10)] }] });
    expect(all.parts[0]).toMatchObject({ secured: 5, graded: 5 });
    const unknown = marksStanding({ parts: [{ id: 'q', label: 'Quizzes', weight: 20, kind: 'best', expected: 1, scores: [s('q1', 10, 10), s('q2', 0, 10)] }] });
    expect(unknown.parts[0]).toMatchObject({ secured: 10, graded: 20 });
  });
  test('attendance by bands from the app’s attendance, proportional, or entered by hand', () => {
    expect(attendanceMarksShare({ mode: 'bands', source: 'app', bands: [{ minPercent: 90, marksPercent: 100 }, { minPercent: 80, marksPercent: 60 }] }, 85)).toBe(0.6);
    expect(attendanceMarksShare({ mode: 'bands', source: 'app', bands: [{ minPercent: 80, marksPercent: 60 }] }, 70)).toBe(0);
    expect(attendanceMarksShare({ mode: 'proportional', source: 'app' }, 85)).toBe(0.85);
    const manual = marksStanding({ parts: [{ id: 'a', label: 'Attendance', weight: 10, kind: 'attendance', scores: [], attendance: { mode: 'proportional', source: 'manual', manualPercent: 50 } }] });
    // Attendance can still fall, so it's an estimate, never "secured".
    expect(manual.secured).toBe(0);
    expect(manual.parts[0]!.estimate).toBe(5);
  });
  test('totals, the grade at the current pace, and what each grade needs from what’s left', () => {
    const st = marksStanding(course, 85);
    // 16.5 + 2.5 + 21 = 40 secured of 52.5 marked; attendance (3 of 5 at 85%) is an estimate.
    expect(st.secured).toBe(40);
    expect(st.graded).toBe(52.5);
    // 40 + 3 + (40 / 52.5) × 42.5 = 75.38, shown rounded down.
    expect(st.projected!.marks).toBe(75.3);
    expect(st.projected!.letter).toBe('B-');
    const b = st.needed.find((n) => n.letter === 'B')!;
    expect(b).toMatchObject({ marks: 38, reachable: true, secured: false });
    expect(b.average).toBeCloseTo(38 / 47.5);
    expect(st.needed.find((n) => n.letter === 'A')!.reachable).toBe(false);
    expect(letterFor(54.9)).toBe('F');
    expect(letterFor(90)).toBe('A');
  });
  test('reads the first stored version (a fixed split with one entry per part)', () => {
    const m = normalizeMarks({ components: [{ id: 'mid', label: 'Mid-term', weight: 30 }, { id: 'fin', label: 'Final', weight: 40, final: true }], entries: [{ componentId: 'mid', got: 20, outOf: 30 }] })!;
    expect(m.parts[0]).toMatchObject({ kind: 'exam', scores: [{ got: 20, outOf: 30 }] });
    expect(m.parts[1]).toMatchObject({ final: true, scores: [] });
    expect(normalizeMarks(undefined)).toBeUndefined();
  });
  test('first-version entries with no split of their own use the department’s published split', () => {
    const published = [{ id: 'ct', label: 'Class tests', weight: 20 }, { id: 'mid', label: 'Mid-term', weight: 30 }];
    const m = normalizeMarks({ entries: [{ componentId: 'mid', got: 24, outOf: 30 }] }, published)!;
    expect(m.parts.map((p) => p.label)).toEqual(['Class tests', 'Mid-term']);
    expect(m.parts[1]!.scores[0]).toMatchObject({ got: 24, outOf: 30 });
    expect(normalizeMarks({ entries: [] }, published)).toBeUndefined();
  });
  test('the marks shown never disagree with their grade: shown marks round down, marks still needed round up', () => {
    // 89.97 of 100: an A- (the A starts at 90), so it reads 89.9, not 90.0.
    const near = marksStanding({ parts: [{ id: 'x', label: 'All', weight: 100, kind: 'exam', scores: [s('x', 8997, 10000)] }] });
    expect(near.projected).toEqual({ marks: 89.9, letter: 'A-' });
    expect(near.secured).toBe(89.9);
    // 0.03 more is needed for the A; "0.0 more" would be wrong.
    const half = marksStanding({ parts: [{ id: 'a', label: 'Mid', weight: 50, kind: 'exam', scores: [s('a', 4497, 5000)] }, { id: 'b', label: 'Final', weight: 50, kind: 'exam', scores: [] }] });
    expect(half.needed.find((n) => n.letter === 'A')!.marks).toBe(45.1);
  });
});
