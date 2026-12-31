import { describe, it, expect } from 'vitest';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { ConsoleFailure } from '../../../console-sessions/console-failure';
import { guestFailureOf } from './guest-failure';

describe('guestFailureOf', () => {
  it.each([
    ['InvalidState', 'machine_stopped'],
    ['NotFound', 'machine_stopped'],
    ['Unsupported', 'upstream_failed'],
    ['Failed', 'upstream_failed'],
  ] as const)('ends the session for %s with %s', (kind, reason) => {
    const failure = guestFailureOf(new LibvirtAdapterError(kind));

    expect(failure).toBeInstanceOf(ConsoleFailure);
    expect(failure).toMatchObject({ closeReason: reason });
  });

  it.each([
    new LibvirtAdapterError(
      'ConnectionLost',
      undefined,
      'guest_rdp_unreachable',
    ),
    new LibvirtAdapterError('NotFound', undefined, 'guest_address_unknown'),
    new LibvirtAdapterError('Denied', undefined, 'console_forwarding_refused'),
    new LibvirtAdapterError('Timeout'),
    new Error('anything else'),
  ])('leaves %s as it is', (error) => {
    expect(guestFailureOf(error)).toBe(error);
  });
});
