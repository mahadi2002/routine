import { describe, expect, test } from 'vitest';
import { staffError } from './calendarAdmin';

/** What staff read when the database refuses something. */
describe('staff error messages', () => {
  test('our own messages from SQL are kept, capitalised', () => {
    expect(staffError({ message: 'Take it down first, then edit it.', code: '42501' }).message).toBe('Take it down first, then edit it.');
    expect(staffError({ message: 'the end date must be in the future', code: '22023' }).message).toBe('The end date must be in the future');
  });
  test('Postgres’s own wording never reaches staff', () => {
    const quiet = console.warn;
    console.warn = () => {};
    try {
      expect(staffError({ message: 'duplicate key value violates unique constraint "x_pkey"', code: '23505' }).message).toBe('That already exists. Reload to see it, then change that one instead.');
      for (const e of [
        { message: 'new row for relation "announcements" violates check constraint "announcements_title_check"', code: '23514' },
        { message: 'null value in column "title" of relation "announcements" violates not-null constraint', code: '23502' },
        { message: 'invalid input syntax for type integer: "abc"', code: '22P02' },
      ]) {
        expect(staffError(e).message).toBe('The server didn’t accept some of what was entered. Check the fields and try again.');
      }
    } finally {
      console.warn = quiet;
    }
    expect(staffError({ message: 'new row violates row-level security policy for table "x"', code: '42501' }).message).toMatch(/^You don’t have permission/);
  });
});
