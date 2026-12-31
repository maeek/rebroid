import { describe, it, expect } from 'vitest';
import { EngineError, engineErrorKinds, mayHaveRun } from './engine-error';

describe(EngineError.name, () => {
  it.each(engineErrorKinds)('has a message of its own for %s', (kind) => {
    const error = new EngineError(kind);
    expect(error).toMatchObject({ name: 'EngineError', kind });
    expect(error.message).toMatch(/^\S.*\.$/);
  });

  it('keeps a message on one short line', () => {
    expect(new EngineError('failed', ' one\r\n\ttwo\u2028three ').message).toBe(
      'one two three',
    );
    expect(new EngineError('failed', 'x'.repeat(301)).message).toHaveLength(
      300,
    );
  });

  it('says of a lost answer alone that the change may have been made', () => {
    expect(
      engineErrorKinds.filter((kind) => mayHaveRun(new EngineError(kind))),
    ).toEqual(['timeout', 'connection-lost']);
    expect(mayHaveRun(new Error('The connection was lost.'))).toBe(false);
  });
});
