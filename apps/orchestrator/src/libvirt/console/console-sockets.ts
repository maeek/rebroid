import { isAbsolute, resolve, sep } from 'node:path';

/** The directories of `LIBVIRT_CONSOLE_SOCKET_DIRS`, kept as normalized absolute paths. */
export type ConsoleSocketDirs = readonly string[];

/**
 * Whether `socketPath` is lexically inside one of `dirs`. `..` segments are
 * resolved first, so `/var/lib/libvirt/qemu/../../x` is outside. Symlinks are
 * the caller's to resolve (see `LibvirtConsoleService`).
 */
export const isUnderDirs = (
  socketPath: string,
  dirs: ConsoleSocketDirs,
): boolean => {
  if (!isAbsolute(socketPath) || socketPath.includes('\0')) return false;
  const resolved = resolve(socketPath);
  return dirs.some((dir) => resolved.startsWith(dir + sep));
};
