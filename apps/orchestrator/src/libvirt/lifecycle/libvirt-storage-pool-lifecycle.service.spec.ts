import {
  ErrorNumber,
  type LibvirtClient,
  type NonnullStoragePool,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type {
  HostCallFunction,
  HostCallOptions,
} from '../connection/host-call';
import { parseUuid } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
import { LibvirtStoragePoolLifecycleService } from './libvirt-storage-pool-lifecycle.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const pool: NonnullStoragePool = {
  name: 'images',
  uuid: parseUuid(UUID) as Uint8Array,
};

describe('LibvirtStoragePoolLifecycleService', () => {
  let poolState: number;
  const client = {
    storagePoolLookupByUuid: jest.fn(async ({ uuid }: { uuid: Uint8Array }) => {
      if (Buffer.compare(uuid, pool.uuid) !== 0) {
        throw libvirtError(ErrorNumber.ERR_NO_STORAGE_POOL);
      }
      return { pool };
    }),
    storagePoolGetInfo: jest.fn(async () => ({ state: poolState })),
    storagePoolCreate: jest.fn(),
    storagePoolDestroy: jest.fn(),
    storagePoolUndefine: jest.fn(),
    storagePoolSetAutostart: jest.fn(),
    storageVolLookupByName: jest.fn(async ({ name }: { name: string }) => ({
      vol: { pool: 'p', name, key: `/k/${name}` },
    })),
    storageVolDelete: jest.fn(),
  };
  const options: HostCallOptions[] = [];
  const registry = {
    call: jest.fn(
      async (
        _hostId: string,
        callOptions: HostCallOptions,
        fn: HostCallFunction<unknown>,
      ) => {
        options.push(callOptions);
        try {
          return await fn(
            client as unknown as LibvirtClient,
            new AbortController().signal,
          );
        } catch (error) {
          throw mapLibvirtError(error);
        }
      },
    ),
  };
  const service = new LibvirtStoragePoolLifecycleService(registry as never);

  beforeEach(() => {
    poolState = 2;
    options.length = 0;
    client.storagePoolGetInfo.mockClear();
    for (const call of [
      client.storagePoolCreate,
      client.storagePoolDestroy,
      client.storagePoolUndefine,
      client.storagePoolSetAutostart,
      client.storageVolDelete,
    ]) {
      call.mockReset();
      call.mockResolvedValue(undefined);
    }
  });

  it('makes each action one lifecycle call', async () => {
    await service.activate(ref);
    await service.deactivate(ref);
    await service.remove(ref);
    await service.setAutostart(ref, true);
    await service.setAutostart(ref, false);

    expect(client.storagePoolCreate.mock.calls[0][0]).toEqual({
      pool,
      flags: 0,
    });
    expect(client.storagePoolDestroy.mock.calls[0][0]).toEqual({ pool });
    expect(client.storagePoolUndefine.mock.calls[0][0]).toEqual({ pool });
    expect(
      client.storagePoolSetAutostart.mock.calls.map(([args]) => args),
    ).toEqual([
      { pool, autostart: 1 },
      { pool, autostart: 0 },
    ]);
    expect(options).toHaveLength(5);
    expect(options.every(({ kind }) => kind === 'lifecycle')).toBe(true);
  });

  it('deletes a volume looked up by name in the pool', async () => {
    await service.deleteVolume({ ...ref, name: 'disk.qcow2' });

    expect(client.storageVolLookupByName.mock.calls[0][0]).toEqual({
      pool,
      name: 'disk.qcow2',
    });
    expect(client.storageVolDelete.mock.calls[0][0]).toMatchObject({
      vol: { name: 'disk.qcow2' },
      flags: 0,
    });
  });

  it('is InvalidState for a volume delete refused while the pool is inactive', async () => {
    poolState = 0;
    client.storageVolDelete.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );
    await expect(
      service.deleteVolume({ ...ref, name: 'disk.qcow2' }),
    ).rejects.toMatchObject({ kind: 'InvalidState' });
  });

  it('is NotFound for a malformed UUID or a pool libvirt does not know, without a lifecycle call', async () => {
    await expect(
      service.activate({ hostId: 'h1', uuid: 'nope' }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    await expect(
      service.activate({
        hostId: 'h1',
        uuid: '00000000-0000-4000-8000-00000000dead',
      }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(client.storagePoolCreate).not.toHaveBeenCalled();
  });

  it('reports a generic failure as InvalidState when the state shows the action cannot apply', async () => {
    poolState = 2;
    client.storagePoolCreate.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );
    await expect(service.activate(ref)).rejects.toMatchObject({
      kind: 'InvalidState',
    });

    client.storagePoolUndefine.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );
    await expect(service.remove(ref)).rejects.toMatchObject({
      kind: 'InvalidState',
    });

    poolState = 0;
    client.storagePoolDestroy.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );
    await expect(service.deactivate(ref)).rejects.toMatchObject({
      kind: 'InvalidState',
    });
  });

  it('leaves a generic failure Failed when the state would have allowed the action', async () => {
    poolState = 0;
    client.storagePoolCreate.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );

    await expect(service.activate(ref)).rejects.toMatchObject({
      kind: 'Failed',
    });
  });

  it('does not read the state for an autostart failure', async () => {
    client.storagePoolSetAutostart.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );

    await expect(service.setAutostart(ref, true)).rejects.toMatchObject({
      kind: 'Failed',
    });
    expect(client.storagePoolGetInfo).not.toHaveBeenCalled();
  });
});
