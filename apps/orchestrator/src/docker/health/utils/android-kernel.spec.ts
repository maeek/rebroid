import { it, expect } from 'vitest';
import { androidKernelNote, type KernelListings } from './android-kernel';

const complete: KernelListings = {
  filesystems: 'nodev\tsysfs\nnodev\tbinder\n\text4\n',
  misc: '234 rfkill\n',
  devices: 'Character devices:\n  1 mem\n\nBlock devices:\n  7 loop\n  8 sd\n',
};

it.each<[string, Partial<KernelListings>, string | null]>([
  ['a kernel with binder and loop', {}, null],
  [
    'binder devices without its file system',
    { filesystems: '\text4\n', misc: '122 vndbinder\n123 binder\n' },
    null,
  ],
  [
    'a kernel without binder',
    { filesystems: '\text4\n' },
    expect.stringContaining('no binder support') as string,
  ],
  [
    'a kernel without loop',
    { devices: 'Block devices:\n  8 sd\n' },
    expect.stringContaining('loop kernel module') as string,
  ],
  [
    'files that cannot be read',
    { filesystems: null, misc: null, devices: null },
    null,
  ],
])('notes what %s lacks', (_case, listings, note) => {
  expect(androidKernelNote({ ...complete, ...listings })).toEqual(note);
});
