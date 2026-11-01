import { describe, expect, test } from 'vitest';
import { FEE_SCHEDULES, feeSchedule, taka, trimesterFees } from './fees';
import { calculate, neededGpa } from './gradeCalc';
import { markStanding } from './markCalc';
import { MARK_SCHEMES, publishedScheme } from './markSchemes';

describe('tuition fees (UIU published figures)', () => {
  test('per-term figures reproduce the published programme totals', () => {
    // BSCSE, no waiver: 141 credits × 6,500 + 12 trimester fees × 6,500 + 20,000 admission = Tk 10,14,500.
    const s = feeSchedule('cse');
    expect(141 * s.perCredit + 12 * s.termFee + 20_000).toBe(1_014_500);
    // B.Pharm: 160 × 6,500 + 8 × (9,750 + 5,000) + 20,000 = Tk 11,78,000.
    const p = FEE_SCHEDULES.pharmacy!;
    expect(160 * p.perCredit + 8 * (p.termFee + p.labFee) + 20_000).toBe(1_178_000);
    // BA English at the 15% discount: 123 × 5,525 + 12 × 6,500 + 20,000 = Tk 7,77,575.
    const e = feeSchedule('english');
    expect(123 * e.perCredit + 12 * e.termFee + 20_000).toBe(777_575);
  });
  test('a trimester: waiver on tuition only, retakes at half fee, instalments of the balance', () => {
    const f = trimesterFees({ schedule: feeSchedule('cse'), credits: 12, retakeCredits: 3, waiverPercent: 25, firstTerm: false });
    // 78,000 − 19,500 + 9,750 + 6,500 = 74,750.
    expect(f.total).toBe(74_750);
    expect(f.schedule.map((l) => l.amount)).toEqual([20_000, 21_900, 16_425, 16_425]);
    expect(f.schedule.reduce((n, l) => n + l.amount, 0)).toBe(f.total);
    const first = trimesterFees({ schedule: feeSchedule('cse'), credits: 12, retakeCredits: 0, waiverPercent: 0, firstTerm: true });
    expect(first.total).toBe(78_000 + 6_500 + 20_000 + 2_000);
    expect(taka(1_014_500)).toBe('Tk 10,14,500');
  });
});

describe('CGPA / GPA calculator', () => {
  test('term GPA, new CGPA, and a retake replacing the old grade without adding credits', () => {
    const r = calculate([{ credits: 3, letter: 'A' }, { credits: 3, letter: 'B' }, { credits: 3, letter: 'A', previous: 'F' }], { cgpa: 3.0, credits: 60 });
    expect(r.termGpa).toBe(3.67);
    // 180 + 12 + 9 + 3 × (4 − 0) = 213 over 66 credits.
    expect(r.cgpa).toBe(3.23);
    expect(r.credits).toBe(66);
    expect(calculate([]).termGpa).toBeUndefined();
  });
  test('the GPA needed for a target CGPA, and when it is out of reach', () => {
    expect(neededGpa({ cgpa: 3.0, credits: 60 }, 15, 3.2)).toEqual({ gpa: 4, reachable: true });
    expect(neededGpa({ cgpa: 3.0, credits: 60 }, 15, 3.5)!.reachable).toBe(false);
    expect(neededGpa({ cgpa: 3.9, credits: 60 }, 15, 3.0)).toEqual({ gpa: 0, reachable: true });
  });
});

describe('marks before the final', () => {
  test('published schemes add up to 100 and end in a final exam', () => {
    for (const s of MARK_SCHEMES) {
      expect(s.components.reduce((n, c) => n + c.weight, 0)).toBe(100);
      expect(s.components.filter((c) => c.final)).toHaveLength(1);
    }
    expect(publishedScheme('cse', 'theory')).toBeUndefined();
    expect(publishedScheme('ce', 'lab')!.components.find((c) => c.final)!.weight).toBe(30);
  });
  test('marks so far are scaled to their weights, and the final needed per grade follows UIU bands', () => {
    const scheme = publishedScheme('ce', 'theory')!;
    const st = markStanding(scheme.components, [
      { componentId: 'attendance', got: 5, outOf: 5 },
      { componentId: 'assignment', got: 4, outOf: 5 },
      { componentId: 'ct', got: 34, outOf: 45 },
      { componentId: 'mid', got: 22, outOf: 30 },
    ]);
    // 5 + 4 + 34/45 × 20 + 22 = 46.1 of 60.
    expect(st).toMatchObject({ soFar: 46.1, soFarOf: 60, continuousOf: 60, finalOf: 40 });
    expect(st.needed.find((n) => n.letter === 'A')).toEqual({ letter: 'A', minMarks: 90, final: 43.9, reachable: false });
    expect(st.needed.find((n) => n.letter === 'B')).toEqual({ letter: 'B', minMarks: 78, final: 31.9, reachable: true });
    expect(st.needed.find((n) => n.letter === 'D')!.final).toBe(8.9);
  });
});
