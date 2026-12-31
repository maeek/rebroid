import { it, expect, vi } from 'vitest';
import { ErrorNumber } from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import { LibvirtMachineProvisioningService } from '../provisioning/libvirt-machine-provisioning.service';
import { imageClient, qcow2Header } from '../testing/fake-images';
import { callOn, libvirtError } from '../testing/fake-libvirt';
import { readImportFixture as file } from '../testing/read-fixture';

const capabilities = `<capabilities>
  <host><cpu><arch>x86_64</arch></cpu></host>
  <guest><arch name='x86_64'>
    <emulator>/usr/bin/qemu-system-x86_64</emulator>
    <machine canonical='pc-q35-9.0'>q35</machine>
    <machine>pc-q35-9.0</machine>
    <domain type='qemu'/><domain type='kvm'/>
  </arch></guest>
</capabilities>`;

const domainCapabilities = `<domainCapabilities>
  <path>/usr/bin/qemu-system-x86_64</path>
  <vcpu max='288'/>
  <os supported='yes'>
    <enum name='firmware'><value>efi</value></enum>
    <loader supported='yes'>
      <value>/usr/share/OVMF/OVMF_CODE_4M.fd</value>
      <enum name='secure'><value>no</value></enum>
    </loader>
  </os>
  <cpu><mode name='host-passthrough' supported='yes'/></cpu>
  <devices>
    <video supported='yes'><enum name='modelType'><value>virtio</value></enum></video>
    <graphics supported='yes'><enum name='type'><value>vnc</value></enum></graphics>
  </devices>
</domainCapabilities>`;

const exportedUuid = '5f0e8c1a-90b1-4d1c-9d77-6a5b4c3d2e1f';

const nodeDevices: Record<string, string> = {
  net_br0_52_54_00_11_22_33:
    "<device><capability type='net'><interface>br0</interface></capability></device>",
  pci_0000_01_00_0:
    "<device><capability type='pci'><product id='0x1533'>I210 Gigabit</product><vendor id='0x8086'>Intel</vendor></capability></device>",
  usb_1_2:
    "<device><capability type='usb_device'><bus>1</bus><device>4</device><product id='0xc52b'>Unifying Receiver</product><vendor id='0x046d'>Logitech</vendor></capability></device>",
};

const setup = ({
  machines = [] as { name: string; uuid?: Buffer; xml?: string }[],
  define = async (_args: { xml: string }) => ({
    dom: { uuid: Buffer.from(exportedUuid.replaceAll('-', ''), 'hex') },
  }),
} = {}) => {
  const lookup =
    (matches: (machine: (typeof machines)[number], key: never) => boolean) =>
    async (key: object) => {
      const dom = machines.find((machine) => matches(machine, key as never));
      if (!dom) throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
      return { dom };
    };
  const client = Object.assign(
    imageClient({
      '/images/web-01.qcow2': { format: 'qcow2', content: qcow2Header() },
    }),
    {
      libVersion: 10_002_000,
      connectGetCapabilities: async () => ({ capabilities }),
      connectGetDomainCapabilities: vi.fn(async () => ({
        capabilities: domainCapabilities,
      })),
      nodeGetInfo: async () => ({ cpus: 16, memory: 67_108_864n }),
      storageVolGetPath: async ({ vol }: { vol: { key: string } }) => ({
        name: vol.key,
      }),
      connectListAllStoragePools: async () => ({ pools: [{ name: 'images' }] }),
      storagePoolGetXmlDesc: async () => ({
        xml: '<pool><target><path>/images/</path></target></pool>',
      }),
      connectListAllNetworks: async () => ({ nets: [{ name: 'default' }] }),
      connectListAllNodeDevices: async ({ flags }: { flags: number }) => ({
        devices: Object.keys(nodeDevices)
          .filter((name) => name.startsWith(flags === 16 ? 'net_' : 'usb_'))
          .map((name) => ({ name })),
      }),
      nodeDeviceGetXmlDesc: async ({ name }: { name: string }) => {
        if (nodeDevices[name]) return { xml: nodeDevices[name] };
        throw libvirtError(ErrorNumber.ERR_NO_NODE_DEVICE);
      },
      connectListAllDomains: async () => ({
        domains: machines.map((machine) => ({
          uuid: Buffer.alloc(16, 0x33),
          ...machine,
        })),
      }),
      domainGetXmlDesc: async ({ dom }: { dom: { xml?: string } }) => ({
        xml: dom.xml ?? '<domain/>',
      }),
      domainLookupByName: lookup(
        (machine, { name }: { name: string }) => machine.name === name,
      ),
      domainLookupByUuid: lookup(
        (machine, { uuid }: { uuid: Uint8Array }) =>
          machine.uuid !== undefined && machine.uuid.equals(uuid),
      ),
      domainDefineXmlFlags: vi.fn(define),
    },
  );
  const call = async (_options: unknown, fn: HostCallFunction<unknown>) => {
    try {
      return await callOn(client, fn);
    } catch (error) {
      throw mapLibvirtError(error);
    }
  };
  const service = new LibvirtMachineProvisioningService(
    { call } as never,
    () =>
      ({
        state: 'connected',
        info: { kvm: true, libvirtVersion: '10.2.0', qemuVersion: '9.0.0' },
      }) as never,
  );
  return { client, service };
};

const request = (name: string, uuid = exportedUuid) => ({
  xml: file(name),
  name: 'web-01',
  uuid,
  replaceMacs: [],
});

const defined = (client: ReturnType<typeof setup>['client']) =>
  client.domainDefineXmlFlags.mock.calls[0]?.[0].xml;

it('finds the disk, the network and the firmware of a file', async () => {
  const { service } = setup();
  const plan = await service.planImport('lab', request('rebroid-export.xml'));
  expect(plan).toMatchObject({ reach: [], changes: [], warnings: [] });
  expect(plan.disks[0]).toMatchObject({
    presence: 'found',
    volume: { pool: 'images', path: '/images/web-01.qcow2' },
  });
  expect(plan.interfaces[0].presence).toBe('found');
});

it('says which devices of this host a file would take', async () => {
  const { service } = setup();
  const plan = await service.planImport('lab', request('unraid-gpu.xml'));
  expect(plan.interfaces[0].presence).toBe('found');
  expect(
    plan.reach.flatMap(({ value, device }) =>
      device ? [[value, device]] : [],
    ),
  ).toEqual([
    ['pci 0000:01:00.0', { presence: 'found', name: 'Intel I210 Gigabit' }],
    [
      'usb 046d:c52b',
      { presence: 'found', name: 'Logitech Unifying Receiver' },
    ],
  ]);
});

it('defines what the plan shows', async () => {
  const { client, service } = setup();
  const { xml } = await service.planImport('lab', request('unraid-gpu.xml'));
  await expect(
    service.importMachine('lab', request('unraid-gpu.xml')),
  ).resolves.toEqual({ uuid: exportedUuid });
  expect(defined(client)).toBe(xml);
});

it('leaves firmware variables alone that another machine uses', async () => {
  const { service } = setup({
    machines: [
      {
        name: 'other',
        xml: '<domain><os><nvram>/var/lib/libvirt/qemu/nvram/web-01_VARS.fd</nvram></os></domain>',
      },
    ],
  });
  const plan = await service.planImport('lab', request('rebroid-export.xml'));
  expect(plan.changes.map(({ code }) => code)).toEqual(['nvram']);
});

it.each([
  ['name', { name: 'web-01' }],
  [
    'UUID',
    {
      name: 'other',
      uuid: Buffer.from(exportedUuid.replaceAll('-', ''), 'hex'),
    },
  ],
])('never defines over a machine with the same %s', async (_, machine) => {
  const { client, service } = setup({ machines: [machine] });
  await expect(
    service.importMachine('lab', request('rebroid-export.xml')),
  ).rejects.toMatchObject({ kind: 'InvalidState', reason: 'machine_exists' });
  expect(client.domainDefineXmlFlags).not.toHaveBeenCalled();
});

it('says that libvirt refused the definition, without its words', async () => {
  const { service } = setup({
    define: async () => {
      throw libvirtError(ErrorNumber.ERR_XML_ERROR, 'passwd=secret');
    },
  });
  await expect(
    service.importMachine('lab', request('rebroid-export.xml')),
  ).rejects.toMatchObject({
    reason: 'import_refused',
    message: 'libvirt on the host refused the definition.',
  });
});

it.each([
  [
    'another architecture',
    "<domain type='kvm'><os><type arch='aarch64'>hvm</type></os></domain>",
  ],
  [
    'another hypervisor',
    "<domain type='xen'><os><type>linux</type></os></domain>",
  ],
])('refuses a machine of %s', async (_, xml) => {
  const { service } = setup();
  await expect(
    service.planImport('lab', { ...request('unraid-gpu.xml'), xml }),
  ).rejects.toMatchObject({ reason: 'import_foreign' });
});
