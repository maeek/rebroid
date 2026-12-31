import { describe, it, expect } from 'vitest';
import {
  DomainBlockCommitFlags,
  DomainBlockCopyFlags,
  DomainBlockJobType,
  DomainCheckpointDeleteFlags,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  bandwidthArg,
  blockCommitFlags,
  blockCopyFlags,
  blockCopyParams,
  blockJobOf,
  bytesArg,
  chainImageArg,
  checkpointDeleteFlags,
} from './storage-params';

describe('storage parameters', () => {
  it('takes speed limits in whole MiB/s and copy limits in bytes per second', () => {
    expect(bandwidthArg(undefined)).toBe(0n);
    expect(bandwidthArg(50)).toBe(50n);
    expect(() => bandwidthArg(-1)).toThrow(LibvirtAdapterError);
    expect(() => bandwidthArg(1.5)).toThrow(LibvirtAdapterError);
    expect(blockCopyParams(undefined)).toEqual([]);
    expect(blockCopyParams(2)).toEqual([
      { field: 'bandwidth', value: { type: 4, value: 2n * 1024n * 1024n } },
    ]);
  });

  it('refuses sizes that are not whole bytes', () => {
    expect(bytesArg(1024, 1)).toBe(1024n);
    expect(() => bytesArg(0, 1)).toThrow(LibvirtAdapterError);
    expect(() => bytesArg(Number.MAX_VALUE, 0)).toThrow(LibvirtAdapterError);
  });

  it('names backing images in libvirt’s index notation', () => {
    expect(chainImageArg('vda', 2)).toBe('vda[2]');
    for (const index of [0, 1.5, undefined, null])
      expect(() => chainImageArg('vda', index as number)).toThrow(
        LibvirtAdapterError,
      );
  });

  it('maps requests to libvirt flags', () => {
    expect(blockCommitFlags(true)).toBe(DomainBlockCommitFlags.ACTIVE);
    expect(blockCommitFlags(false)).toBe(0);
    expect(blockCopyFlags({ shallow: true, reuseExternal: true })).toBe(
      DomainBlockCopyFlags.SHALLOW | DomainBlockCopyFlags.REUSE_EXT,
    );
    expect(blockCopyFlags({ shallow: false, reuseExternal: false })).toBe(0);
    expect(checkpointDeleteFlags(undefined)).toBe(0);
    expect(checkpointDeleteFlags('children')).toBe(
      DomainCheckpointDeleteFlags.CHILDREN,
    );
    expect(checkpointDeleteFlags('children-only')).toBe(
      DomainCheckpointDeleteFlags.CHILDREN_ONLY,
    );
  });

  it('reads a block job and whether a mirror waits to be ended', () => {
    expect(
      blockJobOf({ found: 0, type: 0, bandwidth: 0n, cur: 0n, end: 0n }),
    ).toBeNull();
    expect(
      blockJobOf({
        found: 1,
        type: DomainBlockJobType.COPY,
        bandwidth: 10n,
        cur: 100n,
        end: 100n,
      }),
    ).toEqual({
      kind: 'copy',
      current: 100,
      end: 100,
      bandwidthMiBs: 10,
      ready: true,
    });
    expect(
      blockJobOf({
        found: 1,
        type: DomainBlockJobType.PULL,
        bandwidth: 0n,
        cur: 100n,
        end: 100n,
      }),
    ).toMatchObject({ kind: 'pull', ready: false });
    expect(
      blockJobOf({ found: 1, type: 42, bandwidth: 0n, cur: 0n, end: 0n })?.kind,
    ).toBe('unknown');
  });
});
