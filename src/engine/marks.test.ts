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
  test('attendance by bands from the app’s attendance, proportional, or entered by hand', () => {
    expect(attendanceMarksShare({ mode: 'bands', source: 'app', bands: [{ minPercent: 90, marksPercent: 100 }, { minPercent: 80, marksPercent: 60 }] }, 85)).toBe(0.6);
    expect(attendanceMarksShare({ mode: 'bands', source: 'app', bands: [{ minPercent: 80, marksPercent: 60 }] }, 70)).toBe(0);
    expect(attendanceMarksShare({ mode: 'proportional', source: 'app' }, 85)).toBe(0.85);
    const manual = marksStanding({ parts: [{ id: 'a', label: 'Attendance', weight: 10, kind: 'attendance', scores: [], attendance: { mode: 'proportional', source: 'manual', manualPercent: 50 } }] });
    expect(manual.secured).toBe(5);
  });
  test('totals, the grade at the current pace, and what each grade needs from what’s left', () => {
    const st = marksStanding(course, 85);
    // 16.5 + 2.5 + 3 + 21 = 43 secured of 57.5 marked.
    expect(st.secured).toBe(43);
    expect(st.graded).toBe(57.5);
    expect(st.projected!.marks).toBeCloseTo(74.8, 1);
    expect(st.projected!.letter).toBe('B-');
    const b = st.needed.find((n) => n.letter === 'B')!;
    expect(b).toMatchObject({ marks: 35, reachable: true, secured: false });
    expect(b.average).toBeCloseTo(35 / 42.5);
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
});
