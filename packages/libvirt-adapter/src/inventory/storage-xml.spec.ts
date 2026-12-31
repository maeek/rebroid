import { describe, it, expect } from 'vitest';
import { readFixture } from '../testing/read-fixture';
import { readPoolXml, readVolumeXml } from './storage-xml';

describe('reading storage XML', () => {
  it.each([
    ['dir', '/var/lib/libvirt/images'],
    ['fs', '/mnt/fast-ssd'],
    ['netfs', '/var/lib/libvirt/nas-isos'],
    ['logical', '/dev/vg0'],
    ['disk', '/dev'],
    ['iscsi', '/dev/disk/by-path'],
    ['scsi', '/dev/disk/by-path'],
    ['mpath', '/dev/mapper'],
    ['rbd', null],
    ['gluster', null],
    ['zfs', '/dev/zvol/tank'],
  ])('reads a %s pool', (type, path) => {
    expect(readPoolXml(readFixture(`pools/${type}.xml`))).toEqual({
      type,
      path,
    });
  });

  it('calls a pool type it does not know "other"', () => {
    expect(readPoolXml("<pool type='future'/>").type).toBe('other');
  });

  it('reads volume formats', () => {
    expect(readVolumeXml(readFixture('volumes/qcow2.xml'))).toEqual({
      format: 'qcow2',
      capacityBytes: 107374182400,
      allocationBytes: 21474836480,
    });
    expect(readVolumeXml(readFixture('volumes/iso.xml'))).toMatchObject({
      format: 'iso',
      capacityBytes: 2300000000,
    });
    expect(
      readVolumeXml(readFixture('volumes/block-no-format.xml')),
    ).toMatchObject({ format: null, capacityBytes: 53687091200 });
  });

  it('refuses the wrong document', () => {
    expect(() => readPoolXml('<volume/>')).toThrow();
    expect(() => readVolumeXml('<pool/>')).toThrow();
  });
});
