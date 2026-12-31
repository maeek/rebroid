import { it, expect } from 'vitest';
import { getErrorMessage } from './error-message';

it.each([
  [new Error('No such container'), 'No such container'],
  [{ statusCode: 409, message: 'Name in use' }, 'Name in use'],
  ['refused', 'refused'],
  [new Error(''), 'fallback'],
  [{ statusCode: 404 }, 'fallback'],
  [null, 'fallback'],
])('reads the text of %p', (error, text) => {
  expect(getErrorMessage(error, 'fallback')).toBe(text);
});
