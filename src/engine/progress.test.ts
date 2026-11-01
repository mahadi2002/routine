import { describe, expect, test } from 'vitest';
import { priorError, standing } from './progress';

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
