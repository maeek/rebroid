import { describe, it, expect } from 'vitest';
import { ownContainerIdFromMounts } from './own-container-id';

const id = 'c0'.repeat(32);
const other = 'd1'.repeat(32);

describe('the container of this process', () => {
  it.each([
    ['Docker', `/var/lib/docker/containers/${id}/hostname`],
    ['a data disk of its own', `/containers/${id}/resolv.conf`],
    [
      'Podman',
      `/containers/storage/overlay-containers/${id}/userdata/hostname`,
    ],
  ])('is read from the files of %s', (_engine, root) => {
    const file = root.split('/').at(-1);
    expect(
      ownContainerIdFromMounts(
        [
          '2001 1998 0:60 / /proc rw,nosuid - proc proc rw',
          `2005 1998 254:1 /var/lib/docker/containers/${other}/data /logs ro - ext4 /dev/vda1 rw`,
          `2010 1998 254:1 ${root} /etc/${file} rw,relatime - ext4 /dev/vda1 rw`,
        ].join('\n'),
      ),
    ).toBe(id);
  });

  it('is unknown without such a file', () => {
    expect(ownContainerIdFromMounts('')).toBeNull();
    expect(
      ownContainerIdFromMounts(
        `2005 1998 254:1 /var/lib/docker/containers/${other}/data /logs ro - ext4 /dev/vda1 rw`,
      ),
    ).toBeNull();
  });
});
