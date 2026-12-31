import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DomainSnapshotXMLFlags,
  DomainXMLFlags,
  ErrorNumber,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { domainHandle } from '../inventory/handles';
import { uuidBytes } from '../inventory/uuid';
import { callOn, libvirtError } from '../testing/fake-libvirt';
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
    domainListAllSnapshots: vi.fn(async () => ({
      snapshots: Object.keys(created).map((name) => ({ name, dom })),
      ret: 2,
    })),
    domainHasCurrentSnapshot: vi.fn(async () => ({ result: 1 })),
    domainSnapshotCurrent: vi.fn(async () => ({
      snap: { name: 'old', dom },
    })),
    domainSnapshotGetXmlDesc: vi.fn(
      async ({ snap }: { snap: { name: string } }) => ({
        xml: `<domainsnapshot><name>${snap.name}</name><creationTime>${created[snap.name]}</creationTime></domainsnapshot>`,
      }),
    ),
  };
  const calls = {
    call: async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    },
  };
  const service = new LibvirtMachineSnapshotsService(calls as never);
  const listed = async () =>
    (await service.list(ref)).map(({ name, current }) => [name, current]);

  beforeEach(() => vi.clearAllMocks());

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

  it('compares a snapshot with the stored definition, both with secrets', async () => {
    const domain = (vcpus: number) =>
      `<domain type="kvm"><vcpu>${vcpus}</vcpu></domain>`;
    const read = {
      libVersion: 10_000_000,
      domainLookupByUuid: vi.fn(async () => ({ dom })),
      domainSnapshotLookupByName: vi.fn(async () => ({
        snap: { name: 'old', dom },
      })),
      domainSnapshotGetXmlDesc: vi.fn(async () => ({
        xml: `<domainsnapshot>${domain(1)}</domainsnapshot>`,
      })),
      domainGetXmlDesc: vi.fn(async () => ({ xml: domain(2) })),
    };
    const comparing = new LibvirtMachineSnapshotsService({
      call: (_options: unknown, fn: HostCallFunction<unknown>) =>
        callOn(read, fn),
    } as never);

    await expect(comparing.definitionChanges(ref, 'old')).resolves.toEqual([
      { scope: 'setting', name: 'vcpus' },
    ]);
    expect(read.domainSnapshotGetXmlDesc).toHaveBeenCalledWith(
      { snap: { name: 'old', dom }, flags: DomainSnapshotXMLFlags.SECURE },
      expect.anything(),
    );
    expect(read.domainGetXmlDesc).toHaveBeenCalledWith(
      { dom, flags: DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE },
      expect.anything(),
    );
  });
});
