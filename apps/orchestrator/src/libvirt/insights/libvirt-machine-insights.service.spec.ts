import {
  DomainMemoryStatTags,
  DomainMessageType,
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { domainHandle } from '../inventory/handles';
import { parseUuid } from '../inventory/uuid';
import { fakeDomainCapabilities } from '../testing/fake-domain-capabilities';
import { libvirtError } from '../testing/fake-libvirt';
import { LibvirtMachineInsightsService } from './libvirt-machine-insights.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };

const storedXml = `<domain type='kvm'>
  <name>vm</name>
  <memory unit='KiB'>1048576</memory>
  <vcpu>2</vcpu>
  <os><type arch='x86_64' machine='pc-q35-6.2'>hvm</type></os>
  <devices>
    <emulator>/usr/bin/qemu-system-x86_64</emulator>
    <disk type='file' device='disk'><source file='/images/vm.qcow2'/><target dev='vda' bus='virtio'/></disk>
    <disk type='file' device='cdrom'><target dev='sda' bus='sata'/><readonly/></disk>
  </devices>
</domain>`;
const runningXml = storedXml
  .replace('<vcpu>2</vcpu>', '<vcpu>1</vcpu>')
  .replace("<domain type='kvm'>", "<domain type='kvm' id='4'>");

describe('LibvirtMachineInsightsService', () => {
  let dom: NonnullDomain;
  const client = {
    domainLookupByUuid: jest.fn(async () => ({ dom })),
    domainIsPersistent: jest.fn(async () => ({ persistent: 1 })),
    domainGetXmlDesc: jest.fn(async ({ flags }: { flags: number }) => ({
      xml:
        flags & DomainXMLFlags.INACTIVE || dom.id < 0 ? storedXml : runningXml,
    })),
    connectGetDomainCapabilities: jest.fn(async () => ({
      capabilities: fakeDomainCapabilities,
    })),
    domainGetDiskErrors: jest.fn(async () => ({
      errors: [{ disk: 'vda', error: 2 }],
      nerrors: 1,
    })),
    domainGetBlockInfo: jest.fn(async () => ({
      capacity: 20n * 1024n ** 3n,
      allocation: 3n * 1024n ** 3n,
      physical: 3n * 1024n ** 3n,
    })),
    domainMemoryStats: jest.fn(async () => ({
      stats: [{ tag: DomainMemoryStatTags.USABLE, val: 524_288n }],
    })),
    domainGetMessages: jest.fn(async ({ flags }: { flags: number }) => {
      if (flags === DomainMessageType.IOERRORS)
        throw libvirtError(ErrorNumber.ERR_INVALID_ARG, 'unsupported flags');
      return {
        msgs:
          flags === DomainMessageType.TAINTING
            ? ['tainted: custom monitor control commands issued']
            : [],
      };
    }),
    domainGetGuestInfo: jest.fn(async () => {
      throw libvirtError(
        ErrorNumber.ERR_AGENT_UNRESPONSIVE,
        'QEMU guest agent is not connected',
      );
    }),
    domainInterfaceAddresses: jest.fn(
      async ({ source }: { source: number }) => {
        if (source === 1)
          throw libvirtError(ErrorNumber.ERR_AGENT_UNRESPONSIVE, 'no agent');
        return {
          ifaces: [
            {
              name: 'vnet4',
              hwaddr: '52:54:00:00:00:01',
              addrs: [{ type: 0, addr: '192.0.2.8', prefix: 24 }],
            },
          ],
        };
      },
    ),
  };
  const registry = {
    call: jest.fn(
      async (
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
    ),
  };
  const service = new LibvirtMachineInsightsService(registry as never);

  beforeEach(() => {
    jest.clearAllMocks();
    dom = { name: 'vm', uuid: parseUuid(UUID) as Uint8Array, id: 4 };
  });

  it('queries capabilities for the stored machine’s exact emulator, architecture and machine type', async () => {
    const report = await service.compatibility(ref);

    expect(client.connectGetDomainCapabilities).toHaveBeenCalledWith(
      {
        emulatorbin: '/usr/bin/qemu-system-x86_64',
        arch: 'x86_64',
        machine: 'pc-q35-6.2',
        virttype: 'kvm',
        flags: 0,
      },
      expect.anything(),
    );
    expect(report.options['disk.target.bus']).toContain('virtio');
  });

  it('compares the running XML with the stored definition', async () => {
    expect(await service.pendingChanges(ref)).toEqual({
      running: true,
      changes: [
        expect.objectContaining({
          id: 'setting:processor',
          fields: [{ name: 'vcpus', running: '1', next: '2' }],
        }),
      ],
      xml: { running: runningXml, next: storedXml },
    });
    // The running side is read without what the hypervisor fills in at start.
    expect(client.domainGetXmlDesc).toHaveBeenCalledWith(
      { dom: domainHandle(dom.uuid), flags: DomainXMLFlags.MIGRATABLE },
      expect.anything(),
    );
  });

  it('has nothing pending for a machine that is off', async () => {
    dom = { ...dom, id: -1 };

    expect(await service.pendingChanges(ref)).toEqual({
      running: false,
      changes: [],
      xml: null,
    });
  });

  it('reports disk errors, guest memory and messages, and skips empty drives', async () => {
    const health = await service.health(ref);

    expect(health.disks).toEqual([
      {
        target: 'vda',
        device: 'disk',
        capacityBytes: 20 * 1024 ** 3,
        allocationBytes: 3 * 1024 ** 3,
        physicalBytes: 3 * 1024 ** 3,
        error: 'no-space',
      },
      {
        target: 'sda',
        device: 'cdrom',
        capacityBytes: null,
        allocationBytes: null,
        physicalBytes: null,
        error: 'none',
      },
    ]);
    expect(client.domainGetBlockInfo).toHaveBeenCalledTimes(1);
    expect(health.memory?.usableBytes).toBe(512 * 1024 ** 2);
    expect(health.memory?.availableBytes).toBeNull();
    expect(health.messages).toEqual([
      {
        kind: 'tainting',
        text: 'tainted: custom monitor control commands issued',
      },
    ]);
    expect(health.pendingChanges).toBe(1);
  });

  it('asks a machine that is off for nothing that needs a run', async () => {
    dom = { ...dom, id: -1 };

    const health = await service.health(ref);

    expect(health.memory).toBeNull();
    expect(client.domainGetDiskErrors).not.toHaveBeenCalled();
    expect(client.domainMemoryStats).not.toHaveBeenCalled();
  });

  it('keeps the other address sources when the guest agent does not answer', async () => {
    const guest = await service.guest(ref);

    expect(guest.agent).toBe('unavailable');
    expect(guest.os).toBeNull();
    expect(guest.addresses).toEqual([
      { source: 'agent', status: 'unavailable', interfaces: [] },
      {
        source: 'lease',
        status: 'ok',
        interfaces: [
          {
            name: 'vnet4',
            mac: '52:54:00:00:00:01',
            addresses: [{ address: '192.0.2.8', prefix: 24, family: 'ipv4' }],
          },
        ],
      },
      expect.objectContaining({ source: 'arp', status: 'ok' }),
    ]);
  });

  it('never asks for logged-in users', async () => {
    await service.guest(ref);

    const [{ types }] = client.domainGetGuestInfo.mock.calls[0] as unknown as [
      { types: number },
    ];
    expect(types & 1).toBe(0);
  });

  it('fails a read whose host error is not about support', async () => {
    client.domainGetBlockInfo.mockRejectedValueOnce(
      libvirtError(ErrorNumber.ERR_NO_DOMAIN, 'gone'),
    );

    await expect(service.health(ref)).rejects.toMatchObject({
      kind: 'NotFound',
    });
  });
});
