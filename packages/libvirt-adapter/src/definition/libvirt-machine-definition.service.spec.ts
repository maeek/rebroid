import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DomainXMLFlags,
  ErrorNumber,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { parseUuid } from '../inventory/uuid';
import { definitionRevision } from '../xml/machine-definition-xml';
import { imageClient, qcow2Header } from '../testing/fake-images';
import { callOn, libvirtError } from '../testing/fake-libvirt';
import { LibvirtMachineDefinitionService } from './libvirt-machine-definition.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const xml = `<domain type='kvm'>
  <name>vm</name>
  <memory unit='KiB'>1048576</memory>
  <vcpu>1</vcpu>
  <devices>
    <graphics type='vnc' port='-1' autoport='yes' passwd='hunter2'/>
  </devices>
</domain>`;

describe('LibvirtMachineDefinitionService', () => {
  let dom: NonnullDomain;
  let persistent: number;
  let stored: string;
  const client = {
    ...imageClient({
      '/images/guest.img': {
        format: 'qcow2',
        content: qcow2Header({ backing: '/etc/shadow' }),
      },
      '/images/own.qcow2': { format: 'qcow2', content: qcow2Header() },
    }),
    connectListAllNodeDevices: vi.fn(async () => ({
      devices: [{ name: 'pci_0' }, { name: 'usb_0' }, { name: 'mdev_0' }],
    })),
    nodeDeviceGetXmlDesc: vi.fn(async ({ name }: { name: string }) => {
      const caps: Record<string, string> = {
        pci_0:
          '<capability type="pci"><domain>0</domain><bus>16</bus><slot>1</slot><function>0</function></capability>',
        usb_0:
          '<capability type="usb_device"><bus>1</bus><device>4</device><vendor id="0x1234"/><product id="0x5678">Keyboard</product></capability>',
        mdev_0:
          '<capability type="mdev"><uuid>' + UUID + '</uuid></capability>',
      };
      return { xml: '<device><path>private</path>' + caps[name] + '</device>' };
    }),
    domainLookupByUuid: vi.fn(async () => ({ dom })),
    domainIsPersistent: vi.fn(async () => ({ persistent })),
    domainGetXmlDesc: vi.fn(async () => ({ xml: stored })),
    domainDefineXmlFlags: vi.fn(async ({ xml: next }: { xml: string }) => {
      stored = next;
      return { dom };
    }),
  };
  const calls = {
    call: vi.fn(async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    }),
  };
  const service = new LibvirtMachineDefinitionService(calls as never);

  it('projects only usable passthrough addresses', async () => {
    const devices = await service.hostDevices(ref);
    expect(devices.map((item) => item.type)).toEqual(['pci', 'usb', 'mdev']);
    expect(devices[0].source).toContain('bus="0x10"');
    expect(devices[1].source).toContain('device="4"');
    expect(devices[2].source).toContain(UUID);
    expect(JSON.stringify(devices)).not.toContain('private');
  });

  beforeEach(() => {
    dom = { name: 'vm', uuid: parseUuid(UUID) as Uint8Array, id: -1 };
    persistent = 1;
    stored = xml;
    vi.clearAllMocks();
  });

  it('reads the stored definition with secrets for the hash only', async () => {
    const definition = await service.read(ref);

    expect(client.domainGetXmlDesc).toHaveBeenCalledWith(
      { dom, flags: DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE },
      expect.anything(),
    );
    expect(definition).toMatchObject({
      revision: definitionRevision(xml),
      vcpus: 1,
      memoryMiB: 1024,
      persistent: true,
      running: false,
    });
    expect(JSON.stringify(definition)).not.toContain('hunter2');
  });

  it('redefines once, keeping the console password, and reads the result', async () => {
    const result = await service.apply(ref, {
      expectedRevision: definitionRevision(xml),
      resources: { vcpus: 2, memoryMiB: 1024 },
      devices: [],
    });

    expect(client.domainDefineXmlFlags).toHaveBeenCalledTimes(1);
    expect(stored).toContain('passwd="hunter2"');
    expect(result).toMatchObject({
      status: 'applied',
      appliesAt: 'already',
      definition: { vcpus: 2 },
    });
  });

  describe('with a volume as a new disk', () => {
    const add = (volume: string, format: string) =>
      service.apply(ref, {
        expectedRevision: definitionRevision(stored),
        devices: [
          {
            op: 'add',
            kind: 'disk',
            fields: {
              device: 'disk',
              target: volume === 'own.qcow2' ? 'vdb' : 'vdc',
              bus: 'virtio',
              format,
              sourceType: 'volume',
              pool: 'images',
              volume,
              readOnly: false,
            },
          },
        ],
      });

    it('refuses an image that names a file of the host, unless it is read as raw', async () => {
      await expect(add('guest.img', 'qcow2')).rejects.toMatchObject({
        reason: 'disk_image_unsafe',
      });
      expect(client.domainDefineXmlFlags).not.toHaveBeenCalled();

      await expect(add('guest.img', 'raw')).resolves.toMatchObject({
        status: 'applied',
      });
    });

    it('checks only the disks that change', async () => {
      await add('own.qcow2', 'qcow2');
      expect(client.storageVolDownload).toHaveBeenCalledTimes(1);

      await service.apply(ref, {
        expectedRevision: definitionRevision(stored),
        resources: { vcpus: 2, memoryMiB: 1024 },
        devices: [],
      });
      expect(client.storageVolDownload).toHaveBeenCalledTimes(1);
    });

    it('leaves a volume that is missing to libvirt', async () => {
      await expect(add('gone.qcow2', 'qcow2')).resolves.toMatchObject({
        status: 'applied',
      });
    });
  });

  it('says a running machine gets the change at its next start', async () => {
    dom = { ...dom, id: 7 };

    const result = await service.apply(ref, {
      expectedRevision: definitionRevision(xml),
      resources: { vcpus: 2, memoryMiB: 1024 },
      devices: [],
    });

    expect(result).toMatchObject({ appliesAt: 'next-start' });
  });

  it('defines nothing for a stale revision, an invalid change or no change', async () => {
    const stale = await service.apply(ref, {
      expectedRevision: 'f'.repeat(64),
      devices: [],
    });
    const invalid = await service.apply(ref, {
      expectedRevision: definitionRevision(xml),
      devices: [{ op: 'remove', id: 'disk:nope' }],
    });
    const nothing = await service.apply(ref, {
      expectedRevision: definitionRevision(xml),
      devices: [],
    });

    expect(stale).toEqual({ status: 'stale' });
    expect(invalid).toEqual({
      status: 'invalid',
      errors: [{ deviceId: 'disk:nope', field: null, code: 'not_found' }],
    });
    expect(nothing).toMatchObject({ status: 'applied', appliesAt: 'already' });
    expect(client.domainDefineXmlFlags).not.toHaveBeenCalled();
  });

  it('reports a definition the host refuses as rejected, without its message', async () => {
    client.domainDefineXmlFlags.mockRejectedValueOnce(
      libvirtError(ErrorNumber.ERR_XML_ERROR),
    );

    const result = await service.apply(ref, {
      expectedRevision: definitionRevision(xml),
      resources: { vcpus: 2, memoryMiB: 1024 },
      devices: [],
    });

    expect(result).toEqual({
      status: 'invalid',
      errors: [{ deviceId: null, field: null, code: 'rejected' }],
    });
  });

  it('compares what the machine runs with to its stored definition by name only', async () => {
    dom = { ...dom, id: 7 };
    const current = xml.replace('hunter2', 'hunter3');
    client.domainGetXmlDesc
      .mockResolvedValueOnce({ xml: current })
      .mockResolvedValueOnce({ xml });

    const result = await service.discardDifferences(ref);

    expect(client.domainGetXmlDesc).toHaveBeenLastCalledWith(
      { dom, flags: DomainXMLFlags.MIGRATABLE | DomainXMLFlags.SECURE },
      expect.anything(),
    );
    expect(result).toEqual({
      revision: definitionRevision(current),
      differences: [
        {
          scope: 'device',
          id: 'graphics:0',
          kind: 'graphics',
          change: 'changed',
          fields: [],
          beyondFields: true,
        },
      ],
    });
  });

  it('finds nothing to discard on a machine that is off', async () => {
    await expect(service.discardDifferences(ref)).resolves.toEqual({
      revision: definitionRevision(xml),
      differences: [],
    });
  });

  it('refuses a transient machine and an unknown one', async () => {
    persistent = 0;
    await expect(
      service.apply(ref, { expectedRevision: 'a', devices: [] }),
    ).rejects.toMatchObject({ kind: 'Unsupported' });
    await expect(service.read(ref)).resolves.toMatchObject({
      persistent: false,
    });
    client.domainLookupByUuid.mockRejectedValueOnce(
      libvirtError(ErrorNumber.ERR_NO_DOMAIN),
    );
    await expect(service.read(ref)).rejects.toMatchObject({
      kind: 'NotFound',
    });
  });
});
