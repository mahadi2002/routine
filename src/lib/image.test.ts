import { expect, test } from 'vitest';
import { coverSquare } from './image';

test('cover crop takes the centred square', () => {
  expect(coverSquare(400, 300)).toEqual({ sx: 50, sy: 0, side: 300 });
  expect(coverSquare(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 });
  expect(coverSquare(256, 256)).toEqual({ sx: 0, sy: 0, side: 256 });
});
