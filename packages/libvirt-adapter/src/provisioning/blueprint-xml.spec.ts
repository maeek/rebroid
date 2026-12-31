import { describe, it, expect } from 'vitest';
import type { MachineBlueprint } from '../contracts/libvirt-machine-provisioning';
import {
  parseXml,
  childElements,
  firstChild,
  attribute,
  textOf,
} from '../xml/xml-document';
import {
  blueprintDomainXml,
  indentXml,
  linkedVolumeXml,
  newVolumeXml,
  type BlueprintHost,
} from './blueprint-xml';

const pool = '11111111-1111-1111-1111-111111111111';

const blueprint = (
  overrides: Partial<MachineBlueprint> = {},
): MachineBlueprint => ({
  name: 'web-01',
  uuid: '22222222-2222-2222-2222-222222222222',
  osId: 'http://ubuntu.com/ubuntu/24.04',
  vcpus: 2,
  memoryMib: 4096,
  firmware: 'uefi',
  tpm: false,
  cpuMode: 'host-passthrough',
  clock: 'utc',
  hyperv: false,
  diskBus: 'virtio',
  disks: [
    {
      kind: 'new',
      poolUuid: pool,
      volume: 'web-01.qcow2',
      sizeBytes: 1024 ** 3,
      format: 'qcow2',
    },
  ],
  cdrom: { poolUuid: pool, volume: 'ubuntu.iso' },
  network: { kind: 'network', name: 'default' },
  nicModel: 'virtio',
  video: 'virtio',
  sound: false,
  guestAgent: true,
  ...overrides,
});

const host: BlueprintHost = {
  arch: 'x86_64',
  machineType: 'pc-q35-9.0',
  virtType: 'kvm',
  poolNames: new Map([[pool, 'default']]),
  volumeFormats: new Map(),
};

const domain = (xml: string) => parseXml(xml, 'domain').root;

describe('blueprintDomainXml', () => {
  it('names the machine, its UUID and its system for libosinfo', () => {
    const root = domain(blueprintDomainXml(blueprint(), host));
    expect(textOf(firstChild(root, 'name'))).toBe('web-01');
    expect(textOf(firstChild(root, 'uuid'))).toBe(
      '22222222-2222-2222-2222-222222222222',
    );
    expect(blueprintDomainXml(blueprint(), host)).toContain(
      '<libosinfo:os id="http://ubuntu.com/ubuntu/24.04"/>',
    );
  });

  it('boots the installation image first, then the disk, and refers to volumes by pool', () => {
    const root = domain(blueprintDomainXml(blueprint(), host));
    const disks = childElements(firstChild(root, 'devices')!, 'disk');
    expect(disks.map((disk) => attribute(disk, 'device'))).toEqual([
      'disk',
      'cdrom',
    ]);
    const [system, cdrom] = disks;
    expect(attribute(firstChild(system, 'source')!, 'pool')).toBe('default');
    expect(attribute(firstChild(system, 'target')!, 'dev')).toBe('vda');
    expect(attribute(firstChild(system, 'boot')!, 'order')).toBe('2');
    expect(attribute(firstChild(cdrom, 'boot')!, 'order')).toBe('1');
    expect(attribute(firstChild(cdrom, 'target')!, 'dev')).toBe('sda');
  });

  it('gives a machine without an image an empty CD drive and boots its disk first', () => {
    const root = domain(blueprintDomainXml(blueprint({ cdrom: null }), host));
    const [system, cdrom] = childElements(firstChild(root, 'devices')!, 'disk');
    expect(attribute(firstChild(system, 'boot')!, 'order')).toBe('1');
    expect(firstChild(cdrom, 'source')).toBeNull();
    expect(firstChild(cdrom, 'boot')).toBeNull();
  });

  it('turns on Secure Boot, SMM, the TPM and Hyper-V for a Windows blueprint', () => {
    const xml = blueprintDomainXml(
      blueprint({
        firmware: 'uefi-secure',
        tpm: true,
        hyperv: true,
        clock: 'localtime',
        diskBus: 'sata',
      }),
      host,
    );
    expect(xml).toContain('<os firmware="efi">');
    expect(xml).toContain('<feature enabled="yes" name="secure-boot"/>');
    expect(xml).toContain('<smm state="on"/>');
    expect(xml).toContain('<tpm model="tpm-crb">');
    expect(xml).toContain('<hyperv mode="custom">');
    expect(xml).toContain('<clock offset="localtime">');
    // A SATA disk and the CD drive share the `sd` prefix without sharing a name.
    expect(xml).toContain('<target dev="sda" bus="sata"/>');
    expect(xml).toContain('<target dev="sdb" bus="sata"/>');
  });

  it('leaves the firmware to the BIOS when asked and escapes names', () => {
    const xml = blueprintDomainXml(
      blueprint({ firmware: 'bios', network: { kind: 'bridge', name: 'br0' } }),
      { ...host, poolNames: new Map([[pool, 'a&b']]) },
    );
    expect(xml).not.toContain('firmware=');
    expect(xml).toContain('pool="a&amp;b"');
    expect(xml).toContain('<interface type="bridge"><source bridge="br0"/>');
  });

  it('writes the names other tools gave to disks, images and networks', () => {
    const volume = `Bob's "old" & <new> żółw.iso`;
    const root = domain(
      blueprintDomainXml(
        blueprint({
          disks: [{ kind: 'existing', poolUuid: pool, volume }],
          cdrom: { poolUuid: pool, volume },
          network: { kind: 'network', name: 'br:0' },
        }),
        host,
      ),
    );
    const devices = firstChild(root, 'devices')!;
    expect(
      childElements(devices, 'disk').map((disk) =>
        attribute(firstChild(disk, 'source')!, 'volume'),
      ),
    ).toEqual([volume, volume]);
    const source = firstChild(firstChild(devices, 'interface')!, 'source')!;
    expect(attribute(source, 'network')).toBe('br:0');
  });

  it('refuses a pool it was not told about', () => {
    expect(() =>
      blueprintDomainXml(blueprint(), { ...host, poolNames: new Map() }),
    ).toThrow('Unknown pool');
  });
});

describe('volume XML', () => {
  it('makes an empty volume and a linked overlay', () => {
    expect(newVolumeXml('a.qcow2', 10, 'qcow2')).toContain(
      '<format type="qcow2"/>',
    );
    const linked = linkedVolumeXml('a.qcow2', 10, {
      path: '/images/base.qcow2',
      format: 'qcow2',
    });
    expect(linked).toContain('<backingStore><path>/images/base.qcow2</path>');
  });
});

describe('indentXml', () => {
  it('puts each element on its own line and keeps text elements whole', () => {
    expect(
      indentXml(
        '<domain type="kvm"><name>web</name><os><type arch="x86_64">hvm</type><boot dev="hd"/></os><devices></devices></domain>',
      ),
    ).toBe(
      [
        '<domain type="kvm">',
        '  <name>web</name>',
        '  <os>',
        '    <type arch="x86_64">hvm</type>',
        '    <boot dev="hd"/>',
        '  </os>',
        '  <devices></devices>',
        '</domain>',
      ].join('\n'),
    );
  });
});
