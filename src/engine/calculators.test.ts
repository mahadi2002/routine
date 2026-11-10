import { describe, expect, test } from 'vitest';
import { FEE_SCHEDULES, feeSchedule, NO_WAIVER_COURSE, taka, trimesterFees } from './fees';
import { calculate, neededGpa } from './gradeCalc';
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
  test('FYDP, thesis and internship credits and retakes get no waiver; retakes at half or full fee', () => {
    const f = trimesterFees({ schedule: feeSchedule('cse'), credits: 9, noWaiverCredits: 3, retakeCredits: 3, retakeRate: 1, waiverPercent: 50, firstTerm: false });
    // 58,500 − 29,250 + 19,500 + 19,500 + 6,500
    expect(f.total).toBe(74_750);
    expect(NO_WAIVER_COURSE.test('Final Year Design Project I')).toBe(true);
    expect(NO_WAIVER_COURSE.test('Internship')).toBe(true);
    expect(NO_WAIVER_COURSE.test('Data Structures')).toBe(false);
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
    // (3.4 × 60 − 3.33 × 45) / 15 is 3.61 exactly; floating point gives 3.6100000000000003, which must not round to 3.62.
    expect(neededGpa({ cgpa: 3.33, credits: 45 }, 15, 3.4)).toEqual({ gpa: 3.61, reachable: true });
  });
});

describe('published mark splits', () => {
  test('add up to 100 and end in a final exam', () => {
    for (const sc of MARK_SCHEMES) {
      expect(sc.components.reduce((n, c) => n + c.weight, 0)).toBe(100);
      expect(sc.components.filter((c) => c.final)).toHaveLength(1);
    }
    expect(publishedScheme('cse', 'theory')).toBeUndefined();
    expect(publishedScheme('ce', 'lab')!.components.find((c) => c.final)!.weight).toBe(30);
  });
});

test('only thesis, project, internship and capstone courses are kept out of waivers, not courses about projects', () => {
  for (const title of ['Final Year Design Project – I', 'Project and Thesis', 'Capstone Project II', 'Internship / Project', 'Thesis I', 'Research Project'])
    expect(NO_WAIVER_COURSE.test(title), title).toBe(true);
  for (const title of ['Project Management', 'IT Project Management', 'Project Analysis and Evaluation', 'Project Appraisals and Management', 'Project Planning and Construction Management', 'Program and Project Analysis and Design', 'Data Structures'])
    expect(NO_WAIVER_COURSE.test(title), title).toBe(false);
});

test('a pharmacy fee with a changed rate still calls it the semester fee', () => {
  const s = { ...FEE_SCHEDULES.pharmacy!, perCredit: 6_000 };
  expect(trimesterFees({ schedule: s, credits: 14, retakeCredits: 0, waiverPercent: 0, firstTerm: false }).lines.some((l) => l.label === 'Semester fee')).toBe(true);
});
