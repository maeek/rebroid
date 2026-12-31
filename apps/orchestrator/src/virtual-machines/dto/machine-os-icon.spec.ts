import { describe, it, expect } from 'vitest';
import { machineIconForOs } from './machine-os-icon';

describe('machineIconForOs', () => {
  it.each([
    ['http://ubuntu.com/ubuntu/24.04', 'ubuntu'],
    ['http://debian.org/debian/12', 'debian'],
    ['http://fedoraproject.org/fedora/41', 'fedora'],
    ['http://redhat.com/rhel/9.4', 'redhat'],
    ['http://rockylinux.org/rocky/9', 'redhat'],
    ['http://archlinux.org/archlinux/rolling', 'arch'],
    ['http://opensuse.org/opensuse/15.6', 'opensuse'],
    ['http://microsoft.com/win/11', 'windows'],
    ['http://freebsd.org/freebsd/14.1', 'freebsd'],
    ['http://libosinfo.org/linux/2022', 'linux'],
  ])('reads %s as %s', (id, icon) => {
    expect(machineIconForOs(id)).toBe(icon);
  });

  it('has no icon for a missing or unknown system', () => {
    expect(machineIconForOs(null)).toBeNull();
    expect(machineIconForOs('http://haiku-os.org/haiku/r1beta5')).toBeNull();
  });
});
