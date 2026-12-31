import { describe, it, expect } from 'vitest';
import { EngineError } from './engine-error';

describe(EngineError.name, () => {
  it('keeps a message on one short line', () => {
    expect(new EngineError('failed', ' one\r\n\ttwo\u2028three ').message).toBe(
      'one two three',
    );
    expect(new EngineError('failed', 'x'.repeat(301)).message).toHaveLength(
      300,
    );
  });
});
