import { describe, expect, test } from 'vitest';
import { dhakaInputToIso, isoToDhakaInput, textParts } from './announcements';

describe('announcement text', () => {
  test('web addresses become links; trailing punctuation stays text', () => {
    expect(textParts('Results: https://www.uiu.ac.bd/notice/123. Good luck!')).toEqual([
      { text: 'Results: ' },
      { href: 'https://www.uiu.ac.bd/notice/123' },
      { text: '. Good luck!' },
    ]);
    expect(textParts('(see http://example.com/a)')).toEqual([{ text: '(see ' }, { href: 'http://example.com/a' }, { text: ')' }]);
  });
  test('nothing else is linked, and markup stays text', () => {
    expect(textParts('javascript:alert(1) <b>hi</b> ftp://x')).toEqual([{ text: 'javascript:alert(1) <b>hi</b> ftp://x' }]);
    expect(textParts('')).toEqual([]);
  });
  test('Dhaka times round-trip through the form fields', () => {
    expect(dhakaInputToIso('2026-11-03T09:30')).toBe('2026-11-03T03:30:00.000Z');
    expect(isoToDhakaInput('2026-11-03T03:30:00.000Z')).toBe('2026-11-03T09:30');
  });
});
