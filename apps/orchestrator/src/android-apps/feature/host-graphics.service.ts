import { Injectable } from '@nestjs/common';
import { readdir, readFile, readlink } from 'node:fs/promises';
import { basename } from 'node:path';
import type { HostGraphics } from '@rebroid/core/contracts/android-devices';

type HostGraphicsDevice = HostGraphics['devices'][number];

const vendors: Readonly<Record<string, HostGraphicsDevice['vendor']>> = {
  '0x1002': 'amd',
  '0x8086': 'intel',
  '0x10de': 'nvidia',
};

/** The proprietary NVIDIA driver has no Mesa, which Android in a container renders with. */
const unusableDriver = 'nvidia';

/** Where the kernel lists the GPUs, changed in tests. */
export interface GraphicsPaths {
  devices: string;
  sysfs: string;
}

export const readHostGraphics = async ({
  devices,
  sysfs,
}: GraphicsPaths): Promise<HostGraphicsDevice[]> => {
  const names = await readdir(devices).catch(() => []);
  const nodes = names
    .filter((name) => /^renderD\d+$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return Promise.all(
    nodes.map(async (name) => {
      const [vendor, driver] = await Promise.all([
        // Graphics that are not on the PCI bus, as on most ARM boards, have none.
        readFile(`${sysfs}/${name}/device/vendor`, 'utf8').catch(() => ''),
        readlink(`${sysfs}/${name}/device/driver`).catch(() => ''),
      ]);
      return {
        path: `/dev/dri/${name}`,
        vendor: vendors[vendor.trim()] ?? 'other',
        usable: basename(driver) !== unusableDriver,
      };
    }),
  );
};

/** The GPUs of the server that Rebroid runs on, which its Android devices may render with. */
@Injectable()
export class HostGraphicsService {
  async read(): Promise<HostGraphics> {
    return {
      devices: await readHostGraphics({
        devices: '/dev/dri',
        sysfs: '/sys/class/drm',
      }),
    };
  }
}
