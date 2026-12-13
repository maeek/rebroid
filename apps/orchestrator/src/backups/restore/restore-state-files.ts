import { randomUUID } from 'node:crypto';
import {
  cp,
  lchown,
  lstat,
  mkdir,
  readdir,
  rename,
  rm,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { hasErrnoCode, isMissingFileError } from '../../common/errno';

/** Owner given to restored web files when the restore runs as root. */
export interface FileOwner {
  uid: number;
  gid: number;
}

export const pathExists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: unknown) => {
      if (isMissingFileError(error)) return false;
      throw error;
    },
  );

/** Where movePath copies a tree across file systems before it is complete. */
export const partialMovePath = (to: string) => `${to}.partial`;

/**
 * Moves a file or directory. The backups directory is usually another
 * volume than the state it replaces, so a rename across file systems falls
 * back to a copy that keeps modes and times, then removes the source. Either
 * name holds a complete tree at any moment: the copy is renamed into place
 * once complete, and the source is renamed away before it is deleted.
 */
export async function movePath(from: string, to: string) {
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  try {
    await rename(from, to);
  } catch (error) {
    if (!hasErrnoCode(error, 'EXDEV')) throw error;
    const partial = partialMovePath(to);
    await rm(partial, { recursive: true, force: true });
    await cp(from, partial, {
      recursive: true,
      errorOnExist: true,
      force: false,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
    await rename(partial, to);
    const discarded = join(
      dirname(from),
      `.${basename(from)}.${randomUUID()}.moved`,
    );
    await rename(from, discarded);
    await rm(discarded, { recursive: true, force: true });
  }
}

/** Gives a file or directory tree to the owner; symlinks themselves, never their targets. */
export async function chownTree(path: string, owner: FileOwner) {
  await lchown(path, owner.uid, owner.gid);
  const info = await lstat(path);
  if (!info.isDirectory()) return;
  for (const entry of await readdir(path))
    await chownTree(join(path, entry), owner);
}

/** Names in a directory; a missing directory has none. */
export const directoryEntries = (path: string) =>
  readdir(path).catch((error: unknown) => {
    if (isMissingFileError(error)) return [] as string[];
    throw error;
  });
