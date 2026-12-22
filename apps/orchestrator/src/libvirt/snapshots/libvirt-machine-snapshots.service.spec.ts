import { ErrorNumber, type LibvirtClient } from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { domainHandle } from '../inventory/handles';
import { uuidBytes } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
import { LibvirtMachineSnapshotsService } from './libvirt-machine-snapshots.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const dom = domainHandle(uuidBytes(UUID));

describe('LibvirtMachineSnapshotsService', () => {
  const created: Record<string, number> = {
    old: 1_700_000_000,
    new: 1_800_000_000,
  };
  const client = {
    domainListAllSnapshots: jest.fn(async () => ({
      snapshots: Object.keys(created).map((name) => ({ name, dom })),
      ret: 2,
    })),
    domainHasCurrentSnapshot: jest.fn(async () => ({ result: 1 })),
    domainSnapshotCurrent: jest.fn(async () => ({
      snap: { name: 'old', dom },
    })),
    domainSnapshotGetXmlDesc: jest.fn(
      async ({ snap }: { snap: { name: string } }) => ({
        xml: `<domainsnapshot><name>${snap.name}</name><creationTime>${created[snap.name]}</creationTime></domainsnapshot>`,
      }),
    ),
  };
  const registry = {
    call: async (
      _hostId: string,
      _options: unknown,
      fn: HostCallFunction<unknown>,
    ) => {
      try {
        return await fn(
          client as unknown as LibvirtClient,
          new AbortController().signal,
        );
      } catch (error) {
        throw mapLibvirtError(error);
      }
    },
  };
  const service = new LibvirtMachineSnapshotsService(registry as never);
  const listed = async () =>
    (await service.list(ref)).map(({ name, current }) => [name, current]);

  beforeEach(() => jest.clearAllMocks());

  it('lists snapshots newest first, marks the current one and reads no secrets', async () => {
    expect(await listed()).toEqual([
      ['new', false],
      ['old', true],
    ]);
    expect(client.domainSnapshotGetXmlDesc).toHaveBeenCalledWith(
      { snap: { name: 'old', dom }, flags: 0 },
      expect.anything(),
    );
  });

  it('has no current snapshot when there is none or it was just deleted', async () => {
    client.domainHasCurrentSnapshot.mockResolvedValueOnce({ result: 0 });
    expect(await listed()).toEqual([
      ['new', false],
      ['old', false],
    ]);
    expect(client.domainSnapshotCurrent).not.toHaveBeenCalled();

    client.domainSnapshotCurrent.mockRejectedValueOnce(
      libvirtError(ErrorNumber.ERR_NO_DOMAIN_SNAPSHOT),
    );
    expect(await listed()).toEqual([
      ['new', false],
      ['old', false],
    ]);
  });

  it('is Failed for a snapshot whose XML cannot be read', async () => {
    client.domainSnapshotGetXmlDesc.mockResolvedValueOnce({ xml: '<nope' });

    await expect(service.list(ref)).rejects.toMatchObject({ kind: 'Failed' });
  });

  it('is NotFound for a UUID that is not one', async () => {
    await expect(service.list({ ...ref, uuid: 'nope' })).rejects.toMatchObject({
      kind: 'NotFound',
    });
  });
});
