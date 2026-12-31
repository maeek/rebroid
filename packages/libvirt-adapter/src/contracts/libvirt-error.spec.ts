import { describe, it, expect } from 'vitest';
import { LibvirtAdapterError, mayHaveRun } from './libvirt-error';

describe('mayHaveRun', () => {
  it.each([
    [new LibvirtAdapterError('ConnectionLost'), true],
    [new LibvirtAdapterError('Timeout'), true],
    [new LibvirtAdapterError('Timeout', undefined, 'host_busy'), false],
    [new LibvirtAdapterError('HostUnavailable'), false],
    [new LibvirtAdapterError('InvalidState'), false],
    [new Error('aborted'), true],
  ])('%s: %s', (error, expected) => {
    expect(mayHaveRun(error)).toBe(expected);
  });
});

describe('LibvirtAdapterError', () => {
  it('says that a busy host did not run the request', () => {
    expect(
      new LibvirtAdapterError('Timeout', undefined, 'host_busy').message,
    ).toBe('The request waited for other work on the host and was not run.');
  });
});
