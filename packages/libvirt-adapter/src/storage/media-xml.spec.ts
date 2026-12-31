import { describe, it, expect } from 'vitest';
import { newDriveXml, withMedia } from './media-xml';

const media = { pool: 'default', volume: 'virtio-win.iso' };
const domain = (disks: string, machine = 'pc-q35-8.2', arch = 'x86_64') =>
  `<domain><os><type arch='${arch}' machine='${machine}'>hvm</type></os><devices>${disks}</devices></domain>`;
const inserted = `<source pool="default" volume="virtio-win.iso" startupPolicy="optional"/>`;

describe('withMedia', () => {
  const drive = domain(
    `<disk type='file' device='disk'><source file='/vm.qcow2'/><target dev='vda' bus='virtio'/></disk>
     <disk type='file' device='cdrom'><driver name='qemu' type='raw'/><source file='/install.iso' index='1'/><backingStore/><target dev='sda' bus='sata'/><readonly/><boot order='2'/><alias name='sata0-0-0'/></disk>`,
  );

  it('changes the disc and keeps the rest of the drive', () => {
    expect(withMedia(drive, 'sda', media)).toBe(
      `<disk type="volume" device="cdrom"><driver name="qemu" type="raw"/><target dev="sda" bus="sata"/><readonly/><boot order="2"/><alias name="sata0-0-0"/>${inserted}</disk>`,
    );
  });

  it('takes the disc out', () => {
    expect(withMedia(drive, 'sda', null)).toBe(
      `<disk type="file" device="cdrom"><driver name="qemu" type="raw"/><target dev="sda" bus="sata"/><readonly/><boot order="2"/><alias name="sata0-0-0"/></disk>`,
    );
  });

  it('finds no CD drive in a disk or an unknown target', () => {
    expect(withMedia(drive, 'vda', media)).toBeNull();
    expect(withMedia(drive, 'sdb', media)).toBeNull();
  });
});

describe('newDriveXml', () => {
  const disk = (target: string) =>
    `<disk type='file' device='disk'><target dev='${target}' bus='sata'/></disk>`;

  it.each([
    ['pc-q35-8.2', 'x86_64', 'dev="sdb" bus="sata"'],
    ['pc-i440fx-8.2', 'x86_64', 'dev="hda" bus="ide"'],
    ['virt-8.2', 'aarch64', 'dev="sdb" bus="scsi"'],
  ])('adds a drive that a %s has a place for', (machine, arch, target) => {
    expect(newDriveXml(domain(disk('sda'), machine, arch), media)).toBe(
      `<disk type="volume" device="cdrom"><driver name="qemu" type="raw"/>${inserted}<target ${target}/><readonly/></disk>`,
    );
  });

  it('refuses a fifth IDE drive', () => {
    const full = domain(
      ['hda', 'hdb', 'hdc', 'hdd'].map(disk).join(''),
      'pc-i440fx-8.2',
    );
    expect(() => newDriveXml(full, media)).toThrow('no room');
  });
});
