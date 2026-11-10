import { describe, expect, test } from 'vitest';
import { nextTermId, shouldMoveOn, termOverOn, trimesterFor } from './rollover';

const fall = { classesEnd: '2027-01-20', rules: [{ type: 'EXAM_WINDOW', exam: 'FINAL', start: '2027-01-24', end: '2027-02-02' }] } as never;
const spring = { classesStart: '2027-02-09' };

describe('term rollover', () => {
  test('the next term: trimesters run Spring, Summer, Fall; B.Pharm semesters skip Summer', () => {
    expect(nextTermId('uiu-263')).toBe('uiu-271');
    expect(nextTermId('uiu-271')).toBe('uiu-272');
    expect(nextTermId('uiu-263-graduate')).toBe('uiu-271-graduate');
    expect(nextTermId('uiu-263-pharmacy')).toBe('uiu-271-pharmacy');
    expect(nextTermId('uiu-271-pharmacy')).toBe('uiu-273-pharmacy');
    expect(nextTermId('something-else')).toBeUndefined();
  });
  test('the next term is named like the bundled ones', () => {
    expect(trimesterFor('uiu-271')).toEqual({ id: 'uiu-271', institutionId: 'uiu', code: '271', name: 'Spring 2027' });
    expect(trimesterFor('uiu-271-graduate')?.name).toBe('Spring 2027 (graduate)');
  });
  test('the term is over after the final exams', () => {
    expect(termOverOn(fall)).toBe('2027-02-02');
  });
  test('moves on after the term once checked in, and only with the next calendar', () => {
    const later = { classesStart: '2027-02-20' };
    expect(shouldMoveOn(fall, later, '2027-02-01', true)).toBe(false); // finals still on
    expect(shouldMoveOn(fall, later, '2027-02-02', true)).toBe(false); // the last exam day itself
    expect(shouldMoveOn(fall, undefined, '2027-02-10', true)).toBe(false); // no calendar for the next term yet
    expect(shouldMoveOn(fall, later, '2027-02-03', false)).toBe(false); // time to check in first
    expect(shouldMoveOn(fall, later, '2027-02-03', true)).toBe(true);
    // Spring classes start a week after finals: then there's no waiting.
    expect(shouldMoveOn(fall, spring, '2027-02-03', false)).toBe(true);
  });
  test('without a check-in, it still moves on a week before the next classes start', () => {
    const late = { classesStart: '2027-02-15' };
    expect(shouldMoveOn(fall, late, '2027-02-07', false)).toBe(false);
    expect(shouldMoveOn(fall, late, '2027-02-08', false)).toBe(true);
  });
});
