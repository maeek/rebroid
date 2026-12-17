import { openSecret, sealSecret } from './secret-envelope';

describe('secret envelope', () => {
  beforeEach(() => {
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = 'd'.repeat(64);
  });

  afterEach(() => {
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  });

  it('opens what it sealed, for the same context only', () => {
    const sealed = sealSecret(['one', 'two'], 'the value');

    expect(openSecret(['one', 'two'], sealed)).toBe('the value');
    expect(() => openSecret(['one', 'other'], sealed)).toThrow(
      'could not be opened',
    );
  });

  it('answers 503 without a keyring', () => {
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;

    expect(() => sealSecret(['one'], 'value')).toThrow(
      expect.objectContaining({ status: 503 }),
    );
  });
});
