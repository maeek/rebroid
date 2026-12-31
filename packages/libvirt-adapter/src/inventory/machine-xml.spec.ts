import { describe, it, expect } from 'vitest';
import { readFixture } from '../testing/read-fixture';
import { readMachineXml } from './machine-xml';

const read = (name: string) => readMachineXml(readFixture(`machines/${name}`));

describe('reading machine XML', () => {
  it('summarizes a virt-manager Linux guest with UEFI', () => {
    const facts = read('virt-manager-linux-uefi.xml');
    expect(facts).toMatchObject({
      vcpus: 4,
      memoryBytes: 8 * 1024 ** 3,
      firmware: { type: 'uefi', secureBoot: true },
      osId: 'http://fedoraproject.org/fedora/41',
    });
    expect(facts.disks).toEqual([
      {
        target: 'vda',
        bus: 'virtio',
        device: 'disk',
        source: {
          kind: 'file',
          path: '/var/lib/libvirt/images/fedora-workstation.qcow2',
        },
      },
      {
        target: 'sda',
        bus: 'sata',
        device: 'cdrom',
        source: {
          kind: 'file',
          path: '/var/lib/libvirt/images/Fedora-Workstation-Live-41.iso',
        },
      },
      { target: 'sdb', bus: 'sata', device: 'cdrom', source: null },
    ]);
    expect(facts.interfaces).toEqual([
      {
        mac: '52:54:00:6e:1a:2b',
        model: 'virtio',
        attachment: { kind: 'network', network: 'default' },
      },
    ]);
    expect(facts.graphics).toEqual([
      {
        type: 'spice',
        listen: { kind: 'address', address: '127.0.0.1', port: 5900 },
      },
    ]);
  });

  it('summarizes a virsh BIOS guest with every disk source and interface kind', () => {
    const facts = read('virsh-bios.xml');
    expect(facts).toMatchObject({
      vcpus: 2,
      memoryBytes: 2 * 1024 ** 3,
      firmware: { type: 'bios', secureBoot: false },
    });
    expect(facts.disks.map(({ source }) => source)).toEqual([
      { kind: 'block', path: '/dev/vg0/debian-build-01' },
      { kind: 'volume', pool: 'default', volume: 'scratch.qcow2' },
      { kind: 'network', protocol: 'rbd', name: 'rbdpool/debian-data' },
    ]);
    expect(facts.interfaces.map(({ attachment }) => attachment)).toEqual([
      { kind: 'bridge', bridge: 'br0' },
      { kind: 'direct', device: 'eno2' },
      { kind: 'other', type: 'user' },
    ]);
    expect(facts.interfaces[2]).toMatchObject({ model: null });
    expect(facts.graphics).toEqual([
      {
        type: 'vnc',
        listen: { kind: 'address', address: '0.0.0.0', port: null },
      },
      {
        type: 'spice',
        listen: {
          kind: 'socket',
          path: '/run/libvirt/qemu/debian-build-01.spice',
        },
      },
      { type: 'vnc', listen: { kind: 'none' } },
    ]);
  });

  it('summarizes a Windows 11 guest with a TPM and Secure Boot, ignoring what it does not summarize', () => {
    const facts = read('windows-11-tpm-secure-boot.xml');
    expect(facts).toMatchObject({
      vcpus: 8,
      memoryBytes: 16 * 1024 ** 3,
      firmware: { type: 'uefi', secureBoot: true },
    });
    expect(facts.interfaces[0]).toMatchObject({ model: 'e1000e' });
    expect(facts.graphics).toEqual([
      {
        type: 'spice',
        listen: { kind: 'address', address: '127.0.0.1', port: null },
      },
      { type: 'vnc', listen: { kind: 'network', network: 'vnc-net' } },
    ]);
    // The TPM, Hyper-V and timer elements are in the document and in no field.
    expect(JSON.stringify(facts)).not.toContain('tpm');
  });

  it('reads a transient guest like any other', () => {
    expect(read('transient.xml')).toMatchObject({
      vcpus: 1,
      memoryBytes: 1024 ** 3,
      firmware: { type: 'bios' },
    });
  });

  it('treats a firmware without Secure Boot as plain UEFI', () => {
    const xml =
      "<domain type='kvm'><os><type>hvm</type><loader readonly='yes' type='pflash'>/ovmf.fd</loader></os></domain>";
    expect(readMachineXml(xml).firmware).toEqual({
      type: 'uefi',
      secureBoot: false,
    });
  });

  it('gives empty facts for a document without the elements', () => {
    expect(readMachineXml('<domain type="kvm"/>')).toEqual({
      vcpus: null,
      memoryBytes: null,
      firmware: { type: 'bios', secureBoot: false },
      osId: null,
      disks: [],
      interfaces: [],
      graphics: [],
    });
  });

  it('refuses a document that is not a domain', () => {
    expect(() => readMachineXml('<network/>')).toThrow();
  });

  it('never exposes a secret from the XML in its facts', () => {
    const xml =
      "<domain><devices><graphics type='vnc' passwd='hunter2' listen='127.0.0.1'/></devices></domain>";
    expect(JSON.stringify(readMachineXml(xml))).not.toContain('hunter2');
  });
});
