import {
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { parseUuid } from '../inventory/uuid';
import { definitionRevision } from '../xml/machine-definition-xml';
import { libvirtError } from '../testing/fake-libvirt';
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
    connectListAllNodeDevices: jest.fn(async () => ({
      devices: [{ name: 'pci_0' }, { name: 'usb_0' }, { name: 'mdev_0' }],
    })),
    nodeDeviceGetXmlDesc: jest.fn(async ({ name }: { name: string }) => {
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
    connectGetDomainCapabilities: jest.fn(async () => ({
      capabilities:
        '<domainCapabilities><devices><video supported="yes"><enum name="modelType"><value>qxl</value><value>virtio</value></enum></video><tpm supported="no"/></devices></domainCapabilities>',
    })),
    domainLookupByUuid: jest.fn(async () => ({ dom })),
    domainIsPersistent: jest.fn(async () => ({ persistent })),
    domainGetXmlDesc: jest.fn(async () => ({ xml: stored })),
    domainDefineXmlFlags: jest.fn(async ({ xml: next }: { xml: string }) => {
      stored = next;
      return { dom };
    }),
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
  const service = new LibvirtMachineDefinitionService(registry as never);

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
    jest.clearAllMocks();
  });

  it('queries the stored machine’s exact emulator, architecture and machine type', async () => {
    stored = xml.replace(
      '<devices>',
      '<os><type arch="x86_64" machine="pc-q35-6.2">hvm</type></os><devices><emulator>/usr/bin/qemu-system-x86_64</emulator>',
    );
    const options = await service.deviceOptions(ref);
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
    expect(options).toMatchObject({
      'video.model.type': ['qxl', 'virtio'],
      'tpm.model': [],
    });
    expect(options['input.type']).toBeUndefined();
    expect(client.domainDefineXmlFlags).not.toHaveBeenCalled();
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
