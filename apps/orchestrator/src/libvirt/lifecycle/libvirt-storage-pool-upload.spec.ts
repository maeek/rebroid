import { PassThrough, Readable, Writable } from 'node:stream';
import {
  ErrorNumber,
  type LibvirtClient,
  type NonnullStoragePool,
} from '@rebroid/libvirt-rpc';
import { parseUuid } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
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
  let writeFails: boolean;
  const client = {
    storagePoolLookupByUuid: jest.fn(async () => ({ pool })),
    storagePoolGetInfo: jest.fn(async () => ({ state: poolState })),
    storageVolLookupByName: jest.fn(),
    storageVolCreateXml: jest.fn(),
    storageVolUpload: jest.fn(),
    storageVolDelete: jest.fn(),
    storagePoolRefresh: jest.fn(),
    close: jest.fn(),
  };
  const registry = {
    connection: jest.fn(() => ({
      openDedicatedClient: async () => client as unknown as LibvirtClient,
    })),
    call: jest.fn(),
  };
  const service = new LibvirtStoragePoolLifecycleService(registry as never);
  const spec = { name: 'disk.qcow2', sizeBytes: 6 };

  beforeEach(() => {
    poolState = 2;
    received = [];
    writeFails = false;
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
          callback(writeFails ? new Error('stream broke') : null);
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

  it('deletes the partial volume when the stream fails', async () => {
    writeFails = true;
    await expect(
      service.uploadVolume(ref, spec, Readable.from([Buffer.from('abcdef')])),
    ).rejects.toMatchObject({ kind: 'Failed' });
    expect(client.storageVolDelete.mock.calls[0][0]).toMatchObject({ vol });
    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it('deletes the partial volume and rethrows the abort reason on cancel', async () => {
    const body = new PassThrough();
    const controller = new AbortController();
    const reason = new Error('The upload was interrupted.');
    const running = service.uploadVolume(ref, spec, body, controller.signal);
    body.write(Buffer.from('abc'));
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort(reason);
    await expect(running).rejects.toBe(reason);
    expect(client.storageVolDelete).toHaveBeenCalledTimes(1);
    expect(client.close).toHaveBeenCalledTimes(1);
    body.destroy();
  });

  it('falls back to a pooled delete when the upload connection cannot delete', async () => {
    writeFails = true;
    client.storageVolDelete.mockRejectedValue(new Error('gone'));
    const deleteVolume = jest
      .spyOn(service, 'deleteVolume')
      .mockResolvedValue(undefined);
    await expect(
      service.uploadVolume(ref, spec, Readable.from([Buffer.from('abcdef')])),
    ).rejects.toBeDefined();
    expect(deleteVolume).toHaveBeenCalledWith({ ...ref, name: spec.name });
  });
});
