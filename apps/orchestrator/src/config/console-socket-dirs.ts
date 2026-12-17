import { isAbsolute, resolve } from 'node:path';

/** libvirt's per-machine state directory, where it generates VNC sockets. */
export const defaultConsoleSocketDir = '/var/lib/libvirt/qemu';

/** The entries of a comma-separated list of directories, trimmed and without empty ones. */
const entriesOf = (value: string): string[] =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');

/**
 * Whether every entry is an absolute path without a null byte, other than the
 * file system root (which would allow every socket on the host).
 */
export const isConsoleSocketDirList = (value: string): boolean =>
  entriesOf(value).every(
    (entry) =>
      isAbsolute(entry) && !entry.includes('\0') && resolve(entry) !== '/',
  );

/** The normalized directories of a validated list, without duplicates. */
export const consoleSocketDirsOf = (value: string): string[] => [
  ...new Set(entriesOf(value).map((entry) => resolve(entry))),
];
