import { it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readHostGraphics } from './host-graphics.service';

let root: string;
const paths = () => ({ devices: join(root, 'dri'), sysfs: join(root, 'drm') });

const addDevice = async (name: string, vendor?: string, driver?: string) => {
  await writeFile(join(paths().devices, name), '');
  const device = join(paths().sysfs, name, 'device');
  await mkdir(device, { recursive: true });
  if (vendor) await writeFile(join(device, 'vendor'), `${vendor}\n`);
  if (driver) await symlink(`../../drivers/${driver}`, join(device, 'driver'));
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'host-graphics-'));
  await mkdir(paths().devices);
});

afterEach(() => rm(root, { recursive: true, force: true }));

it('names each GPU and says which of them Android cannot use', async () => {
  await addDevice('card0');
  await addDevice('renderD128', '0x10de', 'nvidia');
  await addDevice('renderD129', '0x1002', 'amdgpu');
  await addDevice('renderD130', '0x10de', 'nouveau');
  await addDevice('renderD131');

  await expect(readHostGraphics(paths())).resolves.toEqual([
    { path: '/dev/dri/renderD128', vendor: 'nvidia', usable: false },
    { path: '/dev/dri/renderD129', vendor: 'amd', usable: true },
    { path: '/dev/dri/renderD130', vendor: 'nvidia', usable: true },
    { path: '/dev/dri/renderD131', vendor: 'other', usable: true },
  ]);
});

it('finds none without a graphics folder', async () => {
  await rm(paths().devices, { recursive: true });
  await expect(readHostGraphics(paths())).resolves.toEqual([]);
});
