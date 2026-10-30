import { describe, expect, test } from 'vitest';
import { passwordProblem, passwordStrength } from './password';

describe('passwordProblem', () => {
  test('at least 10 characters, at most 72', () => {
    expect(passwordProblem('short')).toBe('Use at least 10 characters.');
    expect(passwordProblem('a'.repeat(73))).toBe('Use at most 72 characters.');
    expect(passwordProblem('correct horse')).toBeNull();
  });
  test('not the email name', () => {
    expect(passwordProblem('mahadi-2026-pass', 'mahadi@example.com')).toBe("Don't use your email address in the password.");
    expect(passwordProblem('blue river stone', 'mahadi@example.com')).toBeNull();
  });
});

describe('passwordStrength', () => {
  test('too short below 10', () => {
    expect(passwordStrength('abc').label).toBe('Too short');
  });
  test('longer and more varied is stronger', () => {
    expect(passwordStrength('abcdefghij').score).toBeLessThan(passwordStrength('blue river stone kite').score);
    expect(passwordStrength('Blue-River-Stone-42')).toMatchObject({ score: 4, label: 'Strong', hint: undefined });
  });
  test('common words, repeats and sequences are marked down with a hint', () => {
    expect(passwordStrength('password1234')).toMatchObject({ label: 'Weak', hint: 'Avoid common words, repeats and sequences.' });
    expect(passwordStrength('aaaaaaaaaaaa').score).toBe(1);
  });
});
