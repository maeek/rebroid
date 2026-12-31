import { describe, it, expect } from 'vitest';
import type { ImportRequest } from '../contracts/libvirt-machine-import';
import {
  readFixture,
  readImportFixture as file,
} from '../testing/read-fixture';
import { parseImport, readImportFile } from './import-file';
import type { ImportHost } from './import-host';
import { planImport } from './import-plan';

const volume = (name: string, staysInPools = true) => ({
  pool: 'images',
  name,
  path: `/images/${name}`,
  staysInPools,
});

const host = (changes: Partial<ImportHost> = {}): ImportHost => ({
  arch: 'x86_64',
  kvm: true,
  libvirtVersion: '10.2.0',
  qemuVersion: '9.0.0',
  emulators: ['/usr/bin/qemu-system-x86_64'],
  machineTypes: [
    { name: 'pc-i440fx-9.0', canonical: null },
    { name: 'pc', canonical: 'pc-i440fx-9.0' },
    { name: 'pc-q35-9.0', canonical: null },
    { name: 'q35', canonical: 'pc-q35-9.0' },
    { name: 'pc-q35-7.1', canonical: null },
  ],
  loaders: ['/usr/share/OVMF/OVMF_CODE_4M.fd'],
  uefi: true,
  secureBoot: true,
  videoModels: ['virtio', 'vga', 'none'],
  graphics: ['vnc'],
  cpuModes: ['host-passthrough', 'host-model', 'custom'],
  cpuModels: ['Skylake-Client'],
  maxVcpus: 288,
  cpuCount: 16,
  memoryBytes: 64 * 1024 ** 3,
  volumes: new Map(),
  silentPools: new Set(),
  poolDirectories: ['/images'],
  networks: ['default'],
  hasNetworkDevice: (name) => name === 'br0',
  devices: new Map(),
  usedNvram: new Set(),
  ...changes,
});

const plan = (
  xml: string,
  on: ImportHost = host(),
  changes: Partial<ImportRequest> = {},
) => {
  const { uuid } = readImportFile(xml);
  return planImport(
    parseImport(xml),
    {
      xml,
      name: 'web-01',
      uuid: uuid ?? '99999999-9999-4999-8999-999999999999',
      replaceMacs: [],
      ...changes,
    },
    on,
  );
};

const codes = (items: { code: string }[]) => items.map(({ code }) => code);

describe('a file of Rebroid itself', () => {
  const xml = file('rebroid-export.xml');
  const own = host({
    volumes: new Map([['images/web-01.qcow2', volume('web-01.qcow2')]]),
  });

  it('comes back unchanged on the host it is from', () => {
    const result = plan(xml, own);
    expect(result.xml.trim()).toBe(xml.trim());
    expect(result).toMatchObject({
      reach: [],
      changes: [],
      warnings: [],
      osId: 'http://ubuntu.com/ubuntu/24.04',
      vcpus: 2,
      firmware: { type: 'uefi', secureBoot: false },
      disks: [
        { target: 'vda', presence: 'found', source: 'images/web-01.qcow2' },
        { target: 'sda', device: 'cdrom', presence: 'found', source: null },
      ],
      interfaces: [{ mac: '52:54:00:12:34:56', presence: 'found' }],
    });
  });

  it('gets another identity when its own is taken', () => {
    const uuid = '11111111-2222-4333-8444-555555555555';
    const result = plan(xml, own, {
      name: 'copy',
      uuid,
      replaceMacs: ['52:54:00:12:34:56'],
    });
    expect(result.xml).toContain('<name>copy</name>');
    expect(result.xml).toContain(`<uuid>${uuid}</uuid>`);
    // libvirt refuses a machine whose BIOS information has another UUID.
    expect(result.xml).toContain(`<entry name="uuid">${uuid}</entry>`);
    expect(result.xml).not.toContain('<mac');
    expect(codes(result.changes)).toEqual(['uuid', 'mac', 'nvram']);
    expect(result.xml).not.toContain('web-01_VARS.fd');
    expect(result.xml).toContain('template="/usr/share/OVMF/OVMF_VARS_4M.fd"');
  });

  it.each([
    [
      'another machine uses them',
      new Set(['/var/lib/libvirt/qemu/nvram/web-01_VARS.fd']),
    ],
    ['a machine of the host cannot be read', null],
  ])('leaves its firmware variables when %s', (_, usedNvram) => {
    const result = plan(xml, { ...own, usedNvram });
    expect(codes(result.changes)).toEqual(['nvram']);
  });

  it('is kept when its disk and network are not there', () => {
    const result = plan(xml, host({ networks: [] }));
    expect(result.disks[0].presence).toBe('missing');
    expect(result.interfaces[0].presence).toBe('missing');
    expect(result.xml).toContain('volume="web-01.qcow2"');
    expect(result.xml).toContain('network="default"');
  });

  it('does not call a volume missing whose pool is off', () => {
    const result = plan(xml, host({ silentPools: new Set(['images']) }));
    expect(result.disks[0].presence).toBe('unchecked');
  });
});

describe('a machine of virt-manager', () => {
  const windows = readFixture('machines/windows-11-tpm-secure-boot.xml');

  it('keeps Secure Boot with the firmware of this host', () => {
    const result = plan(windows, host({ cpuCount: 4 }));
    expect(codes(result.changes)).toEqual([
      'machine_type',
      'loader',
      'nvram',
      'video',
      'spice',
      'console',
    ]);
    expect(result.firmware).toEqual({ type: 'uefi', secureBoot: true });
    expect(result.xml).not.toContain('<loader');
    expect(result.xml).not.toContain('<nvram');
    expect(result.xml).toContain('machine="pc-q35-9.0"');
    expect(result.xml).not.toContain('type="spice');
    expect(result.xml).toContain(
      '<model type="virtio" heads="1" primary="yes"/>',
    );
    expect(result.warnings).toEqual([
      { code: 'vcpus', value: '8', limit: '4' },
      { code: 'tpm_state', value: null, limit: null },
    ]);
  });

  it('keeps SPICE and QXL where the host has them', () => {
    const result = plan(
      windows,
      host({ graphics: ['vnc', 'spice'], videoModels: ['qxl', 'virtio'] }),
    );
    expect(codes(result.changes)).not.toContain('spice');
    expect(codes(result.changes)).not.toContain('video');
    expect(result.xml).toContain('type="spice"');
  });

  it('takes no path of a run into the definition', () => {
    const xml = `<domain type='kvm'><name>a</name><memory>1</memory><os><type>hvm</type></os><devices>
      <graphics type='vnc' socket='/var/lib/libvirt/qemu/domain-3-a/vnc.sock' sharePolicy='force-shared'>
        <listen type='socket' socket='/var/lib/libvirt/qemu/domain-3-a/vnc.sock'/>
      </graphics></devices></domain>`;
    const result = plan(xml);
    expect(result.xml).not.toContain('vnc.sock');
    expect(codes(result.changes)).toEqual(['console']);
  });

  it('reports nothing of a running Linux machine as reaching out', () => {
    const linux = readFixture('machines/virt-manager-linux-uefi.xml');
    const result = plan(
      linux,
      host({ poolDirectories: ['/var/lib/libvirt/images'] }),
    );
    expect(result.reach).toEqual([]);
  });
});

describe('a machine of Unraid', () => {
  const xml = file('unraid-gpu.xml');
  const devices = new Map([
    ['pci 0000:01:00.0', { presence: 'found' as const, name: 'Intel I210' }],
    ['usb 046d:c52b', { presence: 'missing' as const, name: null }],
  ]);

  it('keeps what reaches into the host and lists all of it', () => {
    const result = plan(xml, host({ devices }));
    expect(
      result.reach.map(({ kind, value, device }) => [
        kind,
        value,
        device?.name,
      ]),
    ).toEqual([
      [
        'host_file',
        '/mnt/user/domains/Windows 10 Gaming/vdisk1.img',
        undefined,
      ],
      ['shared_folder', '/mnt/user/media', undefined],
      ['host_device', 'pci 0000:01:00.0', 'Intel I210'],
      ['host_file', '/mnt/user/isos/vbios/gpu.rom', undefined],
      ['host_device', 'usb 046d:c52b', null],
      ['qemu_arguments', '-global ICH9-LPC.disable_s3=1', undefined],
    ]);
    for (const kept of [
      '<filesystem',
      '<hostdev',
      'qemu:commandline',
      'gpu.rom',
    ]) {
      expect(result.xml).toContain(kept);
    }
  });

  it('takes the emulator of this host', () => {
    const result = plan(xml);
    expect(result.xml).not.toContain('<emulator>');
    expect(result.changes).toContainEqual({
      code: 'emulator',
      from: '/usr/local/sbin/qemu',
      to: '/usr/bin/qemu-system-x86_64',
    });
    expect(codes(result.changes)).not.toContain('machine_type');
  });

  it('runs without KVM, and says so', () => {
    const result = plan(xml, host({ kvm: false }));
    expect(result.xml).toContain('<domain type="qemu"');
    expect(result.xml).toMatch(/<cpu>\s*<topology/);
    expect(result.xml).not.toContain('topoext');
    expect(codes(result.warnings)).toContain('no_kvm');
  });
});

describe('parts that reach out of the machine', () => {
  const result = plan(
    file('reaches-everywhere.xml'),
    host({
      graphics: ['vnc', 'spice'],
      volumes: new Map([['/images/guest.img', volume('guest.img', false)]]),
    }),
  );

  it('lists every one, also those that Rebroid does not know', () => {
    expect(result.reach.map(({ kind, part }) => `${kind} ${part}`)).toEqual([
      'host_file devices/disk',
      'network_disk devices/disk',
      'disk_chain devices/disk',
      'host_file os/kernel',
      'other somethingnew',
      'other devices/interface',
      'script devices/interface/script',
      'host_channel devices/serial',
      'host_channel devices/channel',
      'host_file devices/input/source',
      'network_listen devices/graphics',
      'other devices/shmem',
      'unconfined seclabel',
      'qemu_arguments qemu:override',
    ]);
  });

  it('never has the password of a screen in a finding', () => {
    const { xml: _, ...findings } = result;
    expect(JSON.stringify(findings)).not.toContain('secret');
  });

  it('takes a machine type of the same family only', () => {
    expect(result.xml).toContain('machine="pc-i440fx-9.0"');
    const alone = plan(
      file('reaches-everywhere.xml'),
      host({ machineTypes: [{ name: 'q35', canonical: 'pc-q35-9.0' }] }),
    );
    expect(alone.xml).toContain('machine="pc-i440fx-2.11"');
    expect(codes(alone.warnings)).toContain('machine_type');
  });
});

describe('a file that is no machine', () => {
  it.each([
    ['no XML', 'version: 1'],
    ['another document', '<network><name>default</name></network>'],
    ['a document type', '<!DOCTYPE domain [<!ENTITY x "y">]><domain/>'],
    [
      'nesting without end',
      `<domain>${'<a>'.repeat(5000)}${'</a>'.repeat(5000)}</domain>`,
    ],
  ])('is refused: %s', (_, xml) => {
    expect(() => readImportFile(xml)).toThrow(
      expect.objectContaining({ reason: 'import_unreadable' }),
    );
  });

  it('reads what a file calls its machine', () => {
    expect(readImportFile(file('unraid-gpu.xml'))).toEqual({
      name: 'Windows 10 Gaming',
      uuid: '7c1f0e5a-2b34-4c6d-8e9f-0a1b2c3d4e5f',
      macs: ['52:54:00:aa:bb:01'],
    });
  });
});
