import { describe, it, expect } from 'vitest';
import {
  DomainBlockCommitFlags,
  DomainBlockCopyFlags,
  DomainCheckpointDeleteFlags,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  bandwidthArg,
  blockCommitFlags,
  blockCopyFlags,
  blockCopyParams,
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
});
