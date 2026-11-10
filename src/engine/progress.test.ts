import { describe, expect, test } from 'vitest';
import { priorError, recordStanding, standing } from './progress';

describe('standing across terms', () => {
  test('a prior record and two terms combine into one CGPA and progress', () => {
    const s = standing({ credits: 30, cgpa: 3.5 }, [{ credits: 12, gpa: 4, earned: 12 }, { credits: 12, gpa: 3, earned: 9 }], 141);
    // (30×3.5 + 12×4 + 12×3) / 54 = 189 / 54 = 3.5
    expect(s.cgpa).toBe(3.5);
    expect(s.earned).toBe(51);
    expect(s.progress).toBeCloseTo(51 / 141);
    expect(s.remaining).toBe(90);
  });
  test('without a programme total there is no progress; with nothing graded there is no CGPA', () => {
    expect(standing(undefined, [], undefined)).toEqual({ cgpa: undefined, earned: 0, progress: undefined, remaining: undefined });
    expect(standing({ credits: 0, cgpa: 0 }, [], 141)).toMatchObject({ earned: 0, progress: 0, remaining: 141 });
  });
  test('the prior record is checked', () => {
    expect(priorError({ credits: 30, cgpa: 3.2 })).toBeNull();
    expect(priorError({ credits: 0 })).toBeNull();
    expect(priorError({ credits: -1 })).toMatch(/credits/);
    expect(priorError({ credits: 30, cgpa: 4.5 })).toMatch(/CGPA/);
  });
});

describe('standing from the course record', () => {
  test('a retaken course counts once, with its latest grade', () => {
    // CSE 1111 failed in 251, passed with a B in 252; the record keeps the latest attempt.
    const s = recordStanding(undefined, { CSE1111: { code: 'CSE 1111', letter: 'B', credits: 3, term: '252' }, MAT1101: { code: 'MAT 1101', letter: 'A', credits: 3, term: '251' } }, 140);
    expect(s.earned).toBe(6);
    expect(s.graded).toBe(6);
    expect(s.cgpa).toBe(3.5);
  });
  test('"I passed everything" courses count as earned credits but not in the CGPA', () => {
    const s = recordStanding(undefined, { ENG1011: { code: 'ENG 1011', credits: 3, term: '251' }, MAT1101: { code: 'MAT 1101', letter: 'A', credits: 3, term: '251' } });
    expect(s.earned).toBe(6);
    expect(s.cgpa).toBe(4);
    expect(s.graded).toBe(3);
  });
  test('courses marked on the degree page count, unless a prior record already covers them', () => {
    const record = { CSE1110: { code: 'CSE 1110', credits: 3, manual: true }, CSE2215: { code: 'CSE 2215', letter: 'A' as const, credits: 3, term: '263' } };
    expect(recordStanding(undefined, record)).toMatchObject({ earned: 6, cgpa: 4 });
    // The prior record (30 credits at 3.00) already includes the marked course.
    const withPrior = recordStanding({ credits: 30, cgpa: 3 }, record);
    expect(withPrior.earned).toBe(33);
    expect(withPrior.cgpa).toBe(3.09);
  });
  test('a failed course adds graded credits but no earned credits', () => {
    expect(recordStanding(undefined, { PHY1101: { code: 'PHY 1101', letter: 'F', credits: 3, term: '263' } })).toMatchObject({ earned: 0, cgpa: 0, graded: 3 });
  });
});
