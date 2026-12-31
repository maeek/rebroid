import { describe, it, expect } from 'vitest';
import type { TypedParam } from '@rebroid/libvirt-rpc';
import { guestFactsOf, guestInterfacesOf } from './guest-info';

const text = (field: string, value: string): TypedParam => ({
  field,
  value: { type: 7, value },
});
const count = (field: string, value: number): TypedParam => ({
  field,
  value: { type: 2, value },
});
const bytes = (field: string, value: number): TypedParam => ({
  field,
  value: { type: 4, value: BigInt(value) },
});

describe('guestFactsOf', () => {
  it('reads the operating system, hostname and filesystems with their disks', () => {
    const facts = guestFactsOf([
      text('hostname', 'build-01'),
      text('os.id', 'fedora'),
      text('os.pretty-name', 'Fedora Linux 41'),
      text('os.kernel-release', '6.11.4'),
      text('timezone.name', 'UTC'),
      count('fs.count', 1),
      text('fs.0.mountpoint', '/'),
      text('fs.0.name', 'vda3'),
      text('fs.0.fstype', 'btrfs'),
      bytes('fs.0.total-bytes', 40_000_000_000),
      bytes('fs.0.used-bytes', 12_000_000_000),
      count('fs.0.disk.count', 1),
      text('fs.0.disk.0.alias', 'vda'),
    ]);

    expect(facts).toEqual({
      hostname: 'build-01',
      os: {
        id: 'fedora',
        name: 'Fedora Linux 41',
        version: null,
        kernel: '6.11.4',
        machine: null,
      },
      timezone: 'UTC',
      filesystems: [
        {
          mountpoint: '/',
          name: 'vda3',
          type: 'btrfs',
          totalBytes: 40_000_000_000,
          usedBytes: 12_000_000_000,
          disks: ['vda'],
        },
      ],
    });
  });

  it('leaves out an operating system the agent does not describe', () => {
    expect(guestFactsOf([]).os).toBeNull();
  });
});

describe('guestInterfacesOf', () => {
  it('drops the loopback interface and names address families', () => {
    expect(
      guestInterfacesOf([
        {
          name: 'lo',
          hwaddr: null,
          addrs: [{ type: 0, addr: '127.0.0.1', prefix: 8 }],
        },
        {
          name: 'eth0',
          hwaddr: '52:54:00:AA:BB:CC',
          addrs: [
            { type: 0, addr: '192.0.2.4', prefix: 24 },
            { type: 1, addr: 'fe80::1', prefix: 64 },
          ],
        },
      ]),
    ).toEqual([
      {
        name: 'eth0',
        mac: '52:54:00:aa:bb:cc',
        addresses: [
          { address: '192.0.2.4', prefix: 24, family: 'ipv4' },
          { address: 'fe80::1', prefix: 64, family: 'ipv6' },
        ],
      },
    ]);
  });
});
