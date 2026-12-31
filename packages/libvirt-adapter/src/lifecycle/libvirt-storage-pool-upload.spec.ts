import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Readable, Writable } from 'node:stream';
import {
  ErrorNumber,
  type LibvirtClient,
  type NonnullStoragePool,
} from '@rebroid/libvirt-rpc';
import { parseUuid } from '../inventory/uuid';
import { mapLibvirtError } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostCallFunction } from '../connection/host-call';
import { callOn, libvirtError } from '../testing/fake-libvirt';
import {
  LibvirtStoragePoolLifecycleService,
  uploadVolumeXml,
} from './libvirt-storage-pool-lifecycle.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const pool: NonnullStoragePool = {
  name: 'images',
  uuid: parseUuid(UUID) as Uint8Array,
};
const vol = { pool: 'images', name: 'disk.qcow2', key: '/images/disk.qcow2' };

describe('uploadVolumeXml', () => {
  it('declares the capacity and the format of the name, with escaped text', () => {
    expect(uploadVolumeXml({ name: 'a.img', sizeBytes: 10 })).toBe(
      '<volume><name>a.img</name><capacity unit="bytes">10</capacity><allocation unit="bytes">0</allocation><target><format type="raw"/></target></volume>',
    );
    expect(uploadVolumeXml({ name: 'a.ISO', sizeBytes: 1 })).toContain(
      'type="iso"',
    );
  });

  it('refuses unsafe names, other formats and bad sizes', () => {
    for (const name of ['a.vmdk', 'a..qcow2', '../a.iso', '-a.iso', 'a', '']) {
      expect(() => uploadVolumeXml({ name, sizeBytes: 1 })).toThrow();
    }
    expect(() => uploadVolumeXml({ name: 'a.iso', sizeBytes: 0 })).toThrow();
  });
});

describe('LibvirtStoragePoolLifecycleService.uploadVolume', () => {
  let poolState: number;
  let received: Buffer[];
  const client = {
    storagePoolLookupByUuid: vi.fn(async () => ({ pool })),
    storagePoolGetInfo: vi.fn(async () => ({ state: poolState })),
    storageVolLookupByName: vi.fn(),
    storageVolCreateXml: vi.fn(),
    storageVolUpload: vi.fn(),
    storageVolDelete: vi.fn(),
    storagePoolRefresh: vi.fn(),
    close: vi.fn(),
  };
  const calls = {
    openDedicatedClient: async () => client as unknown as LibvirtClient,
    call: async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    },
  };
  const service = new LibvirtStoragePoolLifecycleService(calls as never);
  const spec = { name: 'disk.qcow2', sizeBytes: 6 };

  beforeEach(() => {
    poolState = 2;
    received = [];
    for (const call of Object.values(client)) call.mockReset();
    client.storagePoolLookupByUuid.mockResolvedValue({ pool });
    client.storagePoolGetInfo.mockImplementation(async () => ({
      state: poolState,
    }));
    client.storageVolLookupByName.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_NO_STORAGE_VOL),
    );
    client.storageVolCreateXml.mockResolvedValue({ vol });
    client.storageVolDelete.mockResolvedValue(undefined);
    client.storagePoolRefresh.mockResolvedValue(undefined);
    client.close.mockResolvedValue(undefined);
    client.storageVolUpload.mockImplementation(async () => ({
      stream: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          received.push(chunk);
          callback();
        },
      }),
    }));
  });

  it('creates the volume, streams the body into it and refreshes the pool', async () => {
    await service.uploadVolume(
      ref,
      spec,
      Readable.from([Buffer.from('abc'), Buffer.from('def')]),
    );

    expect(client.storageVolCreateXml.mock.calls[0][0]).toMatchObject({
      pool,
      xml: expect.stringContaining('<capacity unit="bytes">6</capacity>'),
    });
    expect(client.storageVolUpload.mock.calls[0][0]).toMatchObject({
      vol,
      offset: 0n,
      length: 0n,
    });
    expect(Buffer.concat(received).toString()).toBe('abcdef');
    expect(client.storagePoolRefresh).toHaveBeenCalled();
    expect(client.storageVolDelete).not.toHaveBeenCalled();
    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it('creates a blank volume without opening an upload stream', async () => {
    await service.createVolume(ref, {
      name: 'new.qcow2',
      sizeBytes: 20 * 1024 ** 3,
    });
    expect(client.storageVolCreateXml).toHaveBeenCalledWith(
      expect.objectContaining({
        xml: expect.stringContaining(
          '<capacity unit="bytes">21474836480</capacity>',
        ),
      }),
      expect.anything(),
    );
    expect(client.storageVolUpload).not.toHaveBeenCalled();
    expect(client.storagePoolRefresh).toHaveBeenCalled();
  });

  it('is InvalidState for an inactive pool and creates nothing', async () => {
    poolState = 0;
    await expect(
      service.uploadVolume(ref, spec, Readable.from([Buffer.from('abcdef')])),
    ).rejects.toMatchObject({ kind: 'InvalidState' });
    expect(client.storageVolCreateXml).not.toHaveBeenCalled();
    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it('is InvalidState with a reason for a name the pool already has', async () => {
    client.storageVolLookupByName.mockResolvedValue({ vol });
    await expect(
      service.uploadVolume(ref, spec, Readable.from([Buffer.from('abcdef')])),
    ).rejects.toMatchObject({ kind: 'InvalidState', reason: 'volume_exists' });
    expect(client.storageVolCreateXml).not.toHaveBeenCalled();
  });

  it.each([
    [
      'deletes the volume of a create that may have run',
      new LibvirtAdapterError('Timeout'),
      1,
    ],
    [
      'leaves the volume of a create that was refused',
      libvirtError(ErrorNumber.ERR_STORAGE_VOL_EXIST),
      0,
    ],
  ])('%s', async (_case, error, deletes) => {
    client.storageVolCreateXml.mockImplementation(async () => {
      client.storageVolLookupByName.mockResolvedValue({ vol });
      throw error;
    });
    await expect(service.createVolume(ref, spec)).rejects.toBeDefined();
    expect(client.storageVolDelete).toHaveBeenCalledTimes(deletes);
  });

  it('deletes the partial volume when the stream fails, after the upload ended', async () => {
    client.storageVolUpload.mockImplementation(async () => {
      client.storageVolLookupByName.mockResolvedValue({ vol });
      return {
        stream: new Writable({
          write: (_chunk, _encoding, callback) =>
            callback(new Error('stream broke')),
        }),
      };
    });
    await expect(
      service.uploadVolume(ref, spec, Readable.from([Buffer.from('abcdef')])),
    ).rejects.toMatchObject({ kind: 'Failed' });
    expect(client.storageVolDelete.mock.calls[0][0]).toMatchObject({ vol });
    expect(client.close.mock.invocationCallOrder[0]).toBeLessThan(
      client.storageVolDelete.mock.invocationCallOrder[0],
    );
  });
});
