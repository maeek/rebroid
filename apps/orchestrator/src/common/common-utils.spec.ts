import { describe, it, expect } from 'vitest';
import { getErrorMessage } from './error-message';

describe('common utilities', () => {
  it('formats errors and thrown strings with a configurable fallback', () => {
    expect(getErrorMessage(new Error('boom'))).toBe('boom');
    expect(getErrorMessage('boom')).toBe('boom');
    expect(getErrorMessage(null, 'Unknown Docker error')).toBe(
      'Unknown Docker error',
    );
  });
});
