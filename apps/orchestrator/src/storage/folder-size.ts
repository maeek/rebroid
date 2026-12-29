import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** Entries looked at together, so that a large folder does not hold every worker thread. */
const batchSize = 32;
const blockBytes = 512;

const isGone = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

/** What a folder takes on the disk, without following links and without the folders in `except`. */
export const folderSize = async (
  folder: string,
  except: ReadonlySet<string> = new Set(),
): Promise<number> => {
  let bytes = 0;
  const waiting = [folder];
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const directory = next;
    let entries: Dirent[];
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      // Files come and go while this runs, and some folders are made with their first file.
      if (isGone(error)) continue;
      throw error;
    }
    for (let start = 0; start < entries.length; start += batchSize) {
      const sizes = await Promise.all(
        entries.slice(start, start + batchSize).map(async (entry) => {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) {
            if (!except.has(path)) waiting.push(path);
            return 0;
          }
          try {
            return (await lstat(path)).blocks * blockBytes;
          } catch (error) {
            if (isGone(error)) return 0;
            throw error;
          }
        }),
      );
      bytes += sizes.reduce((sum, size) => sum + size, 0);
    }
  }
  return bytes;
};
