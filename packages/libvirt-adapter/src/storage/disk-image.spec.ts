import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import type { LibvirtClient, NonnullStorageVol } from '@rebroid/libvirt-rpc';
import {
  type FakeImage,
  imageClient,
  qcow2Header,
} from '../testing/fake-images';
import { assertImageStaysInPools, volumeFacts } from './disk-image';

const unsafe = { kind: 'Unsupported', reason: 'disk_image_unsafe' };
const qcow2 = (options?: Parameters<typeof qcow2Header>[0]): FakeImage => ({
  format: 'qcow2',
  content: qcow2Header(options),
});

describe('assertImageStaysInPools', () => {
  const check = async (
    images: Record<string, FakeImage>,
    format = images['/images/disk'].format ?? 'raw',
  ) => {
    const client = imageClient(images);
    const { vol } = await client.storageVolLookupByName({ name: 'disk' });
    await assertImageStaysInPools(
      client as unknown as LibvirtClient,
      vol as NonnullStorageVol,
      format,
      new AbortController().signal,
    );
    return client;
  };

  it.each([
    ['an image on its own', { '/images/disk': qcow2() }],
    ['one of the older version', { '/images/disk': qcow2({ version: 2 }) }],
    [
      'a chain of images in the pools',
      {
        '/images/disk': qcow2({ backing: '/images/middle' }),
        '/images/middle': qcow2({ backing: 'base' }),
        '/images/base': { format: 'raw' },
      },
    ],
  ])('accepts %s', async (_name, images) => {
    await expect(check(images)).resolves.toBeDefined();
  });

  it('does not read an image that is used as raw, whatever its content says', async () => {
    const content = qcow2Header({ backing: '/etc/shadow' });
    const client = await check({ '/images/disk': { format: 'raw', content } });
    expect(client.storageVolDownload).not.toHaveBeenCalled();
  });

  it('checks the format the image is about to be used in, not the one libvirt reports', async () => {
    const content = qcow2Header({ backing: '/etc/shadow' });
    await expect(
      check({ '/images/disk': { format: 'raw', content } }, 'qcow2'),
    ).rejects.toMatchObject(unsafe);
  });

  it.each([
    '/etc/shadow',
    '../../etc/shadow',
    '/images/../etc/shadow',
    'nbd://192.0.2.1/disk',
    'json:{"driver":"file","filename":"/etc/shadow"}',
    // QEMU stops reading the name at the first NUL.
    '/etc/shadow\0/../../images/base',
  ])('refuses the backing file %j', async (backing) => {
    await expect(
      check({
        '/images/disk': qcow2({ backing }),
        '/images/base': { format: 'raw' },
      }),
    ).rejects.toMatchObject(unsafe);
  });

  it('refuses a data file, which libvirt does not report', async () => {
    await expect(
      check({ '/images/disk': qcow2({ dataFile: true }) }),
    ).rejects.toMatchObject(unsafe);
  });

  it('refuses a chain that leaves the pools further down', async () => {
    await expect(
      check({
        '/images/disk': qcow2({ backing: '/images/middle' }),
        // libvirt still has the format from before the guest wrote to it.
        '/images/middle': {
          format: 'raw',
          content: qcow2Header({ backing: '/etc/shadow' }),
        },
      }),
    ).rejects.toMatchObject(unsafe);
  });

  it('reports why it was stopped while the host sends the header', async () => {
    const client = imageClient({ '/images/disk': qcow2() });
    client.storageVolDownload.mockResolvedValue({
      stream: new Readable({ read: () => undefined }),
    });
    const { vol } = await client.storageVolLookupByName({ name: 'disk' });
    const stop = new AbortController();
    const checked = assertImageStaysInPools(
      client as unknown as LibvirtClient,
      vol as NonnullStorageVol,
      'qcow2',
      stop.signal,
    );
    const reason = new Error('deadline');
    setImmediate(() => stop.abort(reason));
    await expect(checked).rejects.toBe(reason);
  });

  it('refuses a chain that leads back to itself', async () => {
    await expect(
      check({ '/images/disk': qcow2({ backing: '/images/disk' }) }),
    ).rejects.toMatchObject(unsafe);
  });

  it.each([
    [
      'a format that can name other files',
      { '/images/disk': { format: 'vmdk' } },
    ],
    [
      'a backing file in such a format',
      {
        '/images/disk': qcow2({ backing: '/images/base' }),
        '/images/base': { format: 'vmdk' },
      },
    ],
    [
      'a header that ends early',
      {
        '/images/disk': {
          format: 'qcow2',
          content: qcow2Header().subarray(0, 80),
        },
      },
    ],
  ])('refuses %s', async (_name, images: Record<string, FakeImage>) => {
    await expect(check(images)).rejects.toMatchObject(unsafe);
  });
});

it.each([
  [
    'a block device',
    "<volume type='block'><target><path>/dev/vg/a</path></target></volume>",
    'raw',
  ],
  [
    'a partition',
    "<volume type='block'><target><format type='linux'/></target></volume>",
    'raw',
  ],
  [
    'an image',
    "<volume type='file'><target><format type='qcow2'/></target></volume>",
    'qcow2',
  ],
])('reads the format of %s', (_name, xml, format) => {
  expect(volumeFacts(xml).format).toBe(format);
});
