import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openSecret, sealSecret } from './secret-envelope';
import { setWorkflowKeyring } from './workflow-keyring';

describe('secret envelope', () => {
  beforeEach(() => {
    setWorkflowKeyring('d'.repeat(64));
  });

  afterEach(() => {
    setWorkflowKeyring(null);
  });

  it('opens what it sealed, for the same context only', () => {
    const sealed = sealSecret(['one', 'two'], 'the value');

    expect(openSecret(['one', 'two'], sealed)).toBe('the value');
    expect(() => openSecret(['one', 'other'], sealed)).toThrow(
      'could not be opened',
    );
  });

  it('answers 503 without a keyring', () => {
    setWorkflowKeyring(null);

    expect(() => sealSecret(['one'], 'value')).toThrow(
      expect.objectContaining({ status: 503 }),
    );
  });
});
