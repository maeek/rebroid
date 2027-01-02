import { describe, it, expect } from 'vitest';
import { containerInspect } from '../testing/fake-container-engine';
import { commandRefusalOf } from './protected-container';
import { withVolumeHostPaths } from './volume-host-paths';

const refusalOf = async (
  Options: Record<string, string> | null,
  { Driver = 'local', RW = true } = {},
) =>
  commandRefusalOf(
    await withVolumeHostPaths(
      containerInspect({
        mounts: [
          {
            Type: 'volume',
            Name: 'data',
            Source: '/var/lib/docker/volumes/data/_data',
            RW,
          },
        ],
      }),
      async () => ({ Driver, Options }),
    ),
    { container: null, displaySidecar: { name: 'rebroid-display-sidecar' } },
    '/run/docker.sock',
  );

describe(withVolumeHostPaths.name, () => {
  it('judges a volume that is a folder of the host like that folder', async () => {
    const bind = (device: string, o = 'bind') => ({ type: 'none', o, device });
    await expect(refusalOf(bind('/etc'))).resolves.toBe('host-path');
    // The whole host holds the socket of its engine.
    await expect(refusalOf(bind('/', 'ro,rbind'))).resolves.toBe(
      'engine-socket',
    );
    await expect(refusalOf(bind('etc'))).resolves.toBe('host-path');
    await expect(refusalOf(bind('/run'))).resolves.toBe('engine-socket');
    await expect(refusalOf(bind('/srv/media'))).resolves.toBeNull();
    await expect(refusalOf(bind('/etc/ssl/certs'))).resolves.toBe('host-path');
    await expect(
      refusalOf(bind('/etc/ssl/certs'), { RW: false }),
    ).resolves.toBeNull();
    // The flag decides, and not a type that looks harmless.
    await expect(
      refusalOf({ type: 'tmpfs', o: 'bind', device: '/etc' }),
    ).resolves.toBe('host-path');
  });

  it.each<Record<string, string>>([
    { type: 'ext4', device: '/dev/sda1' },
    { type: 'proc', device: 'proc' },
    {
      type: 'overlay',
      device: 'overlay',
      o: 'lowerdir=/etc,upperdir=/srv/a,workdir=/srv/b',
    },
  ])('takes $type for the whole host', async (options) => {
    await expect(refusalOf(options)).resolves.toBe('engine-socket');
  });

  it('leaves ordinary volumes, the memory and other servers alone', async () => {
    const ordinary: (Record<string, string> | null)[] = [
      null,
      {},
      { o: 'size=1g' },
      { type: 'tmpfs', device: 'tmpfs', o: 'size=100m' },
      { type: 'nfs', device: ':/export', o: 'addr=192.0.2.1,rw' },
      { type: 'cifs', device: '//nas/media', o: 'username=me' },
    ];
    for (const options of ordinary)
      await expect(refusalOf(options)).resolves.toBeNull();
    await expect(
      refusalOf({ type: 'ext4' }, { Driver: 'plugin' }),
    ).resolves.toBeNull();
  });
});
