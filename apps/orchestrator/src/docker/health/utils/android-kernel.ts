import { readFile } from 'node:fs/promises';

/** The files of `/proc` that say what the kernel offers. Null for one that cannot be read. */
export interface KernelListings {
  filesystems: string | null;
  misc: string | null;
  devices: string | null;
}

const readText = (path: string) =>
  readFile(path, 'utf8').then(
    (text) => text,
    () => null,
  );

export const readKernelListings = async (): Promise<KernelListings> => {
  const [filesystems, misc, devices] = await Promise.all(
    ['/proc/filesystems', '/proc/misc', '/proc/devices'].map(readText),
  );
  return { filesystems, misc, devices };
};

const lists = (text: string | null, name: string) =>
  text?.split('\n').some((line) => line.trim().split(/\s+/).at(-1) === name) ??
  false;

/** What the kernel lacks for Android devices, or null when it lacks nothing or cannot be read. */
export const androidKernelNote = ({
  filesystems,
  misc,
  devices,
}: KernelListings) => {
  if (
    filesystems !== null &&
    !lists(filesystems, 'binder') &&
    !lists(misc, 'binder')
  )
    return 'The kernel of this server has no binder support, so Android devices will not start. Load the binder_linux module first.';
  if (devices !== null && !lists(devices, 'loop'))
    return 'The loop kernel module is not loaded, and Android 16 needs it.';
  return null;
};
