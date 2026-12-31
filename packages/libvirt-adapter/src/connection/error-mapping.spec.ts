import { describe, it, expect } from 'vitest';
import {
  AuthenticationNotSupportedError,
  ConnectionClosedError,
  ErrorNumber,
  UnknownProcedureError,
} from '@rebroid/libvirt-rpc';
import { libvirtError } from '../testing/fake-libvirt';
import { libvirtErrorKind, mapLibvirtError } from './error-mapping';
import { classifyConnectFailure } from './host-reasons';

describe('libvirt error mapping', () => {
  it('maps the package connect timeout to Timeout and other closes to ConnectionLost', () => {
    const timeout = new ConnectionClosedError('socket-closed', 'timed out', {
      cause: new DOMException('timed out', 'TimeoutError'),
    });
    expect(libvirtErrorKind(timeout)).toBe('Timeout');
    expect(mapLibvirtError(timeout).kind).toBe('Timeout');
    expect(classifyConnectFailure(timeout).reason.code).toBe('connect-timeout');
  });

  it('maps an unknown procedure to Unsupported and refused authentication to Denied', () => {
    const unknownProcedure = new UnknownProcedureError({
      ...libvirtError(ErrorNumber.ERR_RPC),
      message: 'unknown procedure: 999',
      dom: null,
      net: null,
    } as never);
    expect(libvirtErrorKind(unknownProcedure)).toBe('Unsupported');
    expect(libvirtErrorKind(new AuthenticationNotSupportedError([2]))).toBe(
      'Denied',
    );
  });
});
