import {
  AuthenticationNotSupportedError,
  ConnectionClosedError,
  ErrorNumber,
  EventOverflowError,
  ProtocolError,
  UnknownProcedureError,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { libvirtError } from '../testing/fake-libvirt';
import {
  libvirtErrorKind,
  mapLibvirtError,
  rawErrorDetail,
} from './error-mapping';

describe('libvirt error mapping', () => {
  it.each([
    [ErrorNumber.ERR_NO_DOMAIN, 'NotFound'],
    [ErrorNumber.ERR_NO_NETWORK, 'NotFound'],
    [ErrorNumber.ERR_NO_STORAGE_POOL, 'NotFound'],
    [ErrorNumber.ERR_NO_STORAGE_VOL, 'NotFound'],
    [ErrorNumber.ERR_OPERATION_INVALID, 'InvalidState'],
    [ErrorNumber.ERR_NO_SUPPORT, 'Unsupported'],
    [ErrorNumber.ERR_OPERATION_UNSUPPORTED, 'Unsupported'],
    [ErrorNumber.ERR_AUTH_FAILED, 'Denied'],
    [ErrorNumber.ERR_ACCESS_DENIED, 'Denied'],
    [ErrorNumber.ERR_OPERATION_TIMEOUT, 'Timeout'],
    [ErrorNumber.ERR_INTERNAL_ERROR, 'Failed'],
    [ErrorNumber.ERR_SYSTEM_ERROR, 'Failed'],
    [ErrorNumber.ERR_OPERATION_FAILED, 'Failed'],
  ])('maps libvirt error %i to %s', (code, kind) => {
    expect(libvirtErrorKind(libvirtError(code))).toBe(kind);
  });

  it('maps connection and protocol failures to ConnectionLost', () => {
    for (const error of [
      new ConnectionClosedError('keepalive-timeout', 'gone'),
      new ConnectionClosedError('socket-closed', 'gone'),
      new ProtocolError('bad frame'),
      new EventOverflowError(1000),
    ]) {
      expect(libvirtErrorKind(error)).toBe('ConnectionLost');
    }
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

  it('keeps adapter errors and falls back to Failed for anything else', () => {
    const adapterError = new LibvirtAdapterError('HostUnavailable');
    expect(mapLibvirtError(adapterError)).toBe(adapterError);
    expect(libvirtErrorKind(new TypeError('x'))).toBe('Failed');
    expect(libvirtErrorKind('text')).toBe('Failed');
  });

  it('returns only a fixed message and puts the raw detail in the log text', () => {
    const raw = libvirtError(
      ErrorNumber.ERR_NO_DOMAIN,
      "Domain not found: no domain with matching uuid 'abc' at /var/lib/libvirt",
    );
    const mapped = mapLibvirtError(raw);
    expect(mapped.message).not.toContain('abc');
    expect(mapped.message).not.toContain('/var/lib');
    expect(rawErrorDetail(raw)).toContain('/var/lib/libvirt');
    expect(rawErrorDetail(raw)).toContain('code=42');
  });
});
