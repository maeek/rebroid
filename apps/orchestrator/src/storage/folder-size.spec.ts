import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderSize } from './folder-size';

describe('folderSize', () => {
  let folder: string;
  const put = async (name: string, kilobytes: number) => {
    const path = join(folder, name);
    await writeFile(path, Buffer.alloc(kilobytes * 1024, 1));
    return (await stat(path)).blocks * 512;
  };

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'rebroid-size-'));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('adds up what the files take, in every folder below it', async () => {
    await mkdir(join(folder, 'a/b'), { recursive: true });
    const sizes = [await put('one', 10), await put('a/b/two', 20)];
    await expect(folderSize(folder)).resolves.toBe(sizes[0] + sizes[1]);
  });

  it('leaves out other places and follows no link', async () => {
    await mkdir(join(folder, 'backups'));
    await put('backups/large', 100);
    const size = await put('own', 8);
    await symlink('/', join(folder, 'root'));
    const total = await folderSize(folder, new Set([join(folder, 'backups')]));
    expect(total - size).toBeLessThan(8 * 1024);
    expect(total).toBeGreaterThanOrEqual(size);
  });

  it('is empty while nothing made the folder', async () => {
    await expect(folderSize(join(folder, 'later'))).resolves.toBe(0);
  });
});
