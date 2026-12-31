import { describe, it, expect } from 'vitest';
import { isUnderDirs } from './console-sockets';

const dirs = ['/var/lib/libvirt/qemu', '/srv/vnc'];

describe('isUnderDirs', () => {
  it.each([
    '/var/lib/libvirt/qemu',
    '/var/lib/libvirt/qemu-evil/vnc.sock',
    '/var/lib/libvirt/qemu/../../../run/docker.sock',
    '/run/user/1000/vnc.sock',
    'relative/vnc.sock',
    '',
    '/var/lib/libvirt/qemu/a\0/vnc.sock',
  ])('refuses %j', (path) => expect(isUnderDirs(path, dirs)).toBe(false));
});
