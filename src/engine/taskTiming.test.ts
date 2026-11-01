import { describe, expect, test } from 'vitest';
import type { EventTypeId } from './types';
import { cgpa, degreeProgress, earnedCredits, gpa, gradePoints, GRADES, passedAll } from './grades';
import { isAssessmentMissed, isMissed, isMissedItem, spanProgress, timingError, timingOfTask } from './taskTiming';

describe('task timing', () => {
  test('tasks without a timing are deadlines', () => {
    expect(timingOfTask({})).toEqual({ mode: 'deadline' });
  });

  test('missed: a deadline passes at its time or at the end of the day', () => {
    const t = { due: '2026-11-05', done: false };
    expect(isMissed(t, '2026-11-05', '23:00')).toBe(false);
    expect(isMissed(t, '2026-11-06', '00:01')).toBe(true);
    expect(isMissed({ ...t, dueTime: '10:00' }, '2026-11-05', '10:01')).toBe(true);
    expect(isMissed({ ...t, done: true }, '2026-12-01', '00:00')).toBe(false);
    expect(isMissed({ done: false }, '2026-12-01', '00:00')).toBe(false);
  });

  test('missed: a period passes at its end', () => {
    const t = { due: '2026-11-05', done: false, timing: { mode: 'period' as const, start: '16:00', end: '18:00' } };
    expect(isMissed(t, '2026-11-05', '17:59')).toBe(false);
    expect(isMissed(t, '2026-11-05', '18:01')).toBe(true);
  });

  test('assessments are missed once their day (or end time) is over and not done', () => {
    expect(isAssessmentMissed({ date: '2026-11-05' }, '2026-11-05', '12:00')).toBe(false);
    expect(isAssessmentMissed({ date: '2026-11-05', end: '11:00' }, '2026-11-05', '12:00')).toBe(true);
    expect(isAssessmentMissed({ date: '2026-11-04', done: true }, '2026-11-05', '12:00')).toBe(false);
  });

  test('span progress', () => {
    const t = { due: '2026-11-10', timing: { mode: 'span' as const, from: '2026-11-01' } };
    expect(spanProgress(t, '2026-10-30')).toBe(0);
    expect(spanProgress(t, '2026-11-05')).toBe(0.5);
    expect(spanProgress(t, '2026-11-12')).toBe(1);
    expect(spanProgress({ due: '2026-11-10' }, '2026-11-05')).toBeUndefined();
  });

  test('timing errors', () => {
    expect(timingError(undefined, { mode: 'deadline' })).toBeNull();
    expect(timingError(undefined, { mode: 'period', start: '10:00', end: '11:00' })).toBe('Pick the day for this time.');
    expect(timingError('2026-11-05', { mode: 'period', start: '11:00', end: '10:00' })).toBe('The end time must be after the start time.');
    expect(timingError('2026-11-05', { mode: 'span', from: '2026-11-06' })).toBe('The first day must be on or before the last day.');
    expect(timingError('2026-11-05', { mode: 'span', from: '2026-11-01' })).toBeNull();
  });
});

describe('CGPA and degree progress', () => {
  test('a retaken course counts only its latest grade', () => {
    expect(cgpa([[{ code: 'CSE 1111', credits: 3, letter: 'C' }, { code: 'MAT 1101', credits: 3, letter: 'A' }], [{ code: 'CSE1111', credits: 3, letter: 'A' }]])).toBe(4);
    expect(cgpa([])).toBeUndefined();
  });
  test('progress towards the degree', () => {
    expect(degreeProgress(70.5, 141)).toBe(0.5);
    expect(degreeProgress(200, 141)).toBe(1);
    expect(degreeProgress(10, undefined)).toBeUndefined();
  });
});

describe('grades', () => {
  test('the scale runs from A (4.00) to F (0) without gaps', () => {
    expect(GRADES).toHaveLength(11);
    expect(gradePoints('A')).toBe(4);
    expect(gradePoints('B+')).toBe(3.33);
    expect(gradePoints('F')).toBe(0);
  });
  test('GPA is credit-weighted', () => {
    expect(gpa([{ credits: 3, letter: 'A' }, { credits: 1, letter: 'B' }])).toBe(3.75);
    expect(gpa([])).toBeUndefined();
  });
  test('passing and earned credits', () => {
    const term = [{ credits: 3, letter: 'A' as const }, { credits: 3, letter: 'F' as const }, { credits: 1, letter: 'C' as const }];
    expect(passedAll(term)).toBe(false);
    expect(earnedCredits(term)).toBe(4);
    expect(passedAll(term.slice(0, 1))).toBe(true);
  });
});

describe('missed items on the agenda', () => {
  const base = { kind: 'task' as const, typeId: 'task' as EventTypeId, date: '2026-11-05', done: false };
  test('tasks and hand-ins are missed once past; CTs and exams never are', () => {
    expect(isMissedItem(base, '2026-11-06', '09:00')).toBe(true);
    expect(isMissedItem({ ...base, start: '10:00' }, '2026-11-05', '10:30')).toBe(true);
    expect(isMissedItem({ ...base, start: '10:00', end: '12:00' }, '2026-11-05', '10:30')).toBe(false);
    expect(isMissedItem({ ...base, kind: 'assessment' as const, typeId: 'assignment' as EventTypeId }, '2026-11-06', '09:00')).toBe(true);
    expect(isMissedItem({ ...base, kind: 'assessment' as const, typeId: 'ct' as EventTypeId }, '2026-11-06', '09:00')).toBe(false);
    expect(isMissedItem({ ...base, done: true }, '2026-11-06', '09:00')).toBe(false);
  });
});
