import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContainerImageGappsCacheService } from './container-image-gapps-cache.service';

describe('ContainerImageGappsCacheService', () => {
  let uploadsDir: string;
  let service: ContainerImageGappsCacheService;

  beforeEach(async () => {
    uploadsDir = await mkdtemp(join(tmpdir(), 'rebroid-gapps-cache-'));
    service = new ContainerImageGappsCacheService({
      getOrThrow: () => uploadsDir,
    } as unknown as ConfigService);
  });

  afterEach(async () => {
    await rm(uploadsDir, { recursive: true, force: true });
  });

  const sha256 = (contents: string) =>
    createHash('sha256').update(contents).digest('hex');

  it('rejects a cache whose package no longer matches its SHA-256', async () => {
    const revision = 'b'.repeat(40);
    const temporary = await service.createTemporaryPath('job-2');
    await writeFile(temporary, 'original');
    const promoted = await service.promote(
      temporary,
      '13',
      revision,
      sha256('original'),
    );
    await writeFile(promoted.packagePath, 'tampered');

    await expect(service.findVerified('13', revision)).resolves.toBeNull();
  });

  it('keeps a verified revision when a replacement changes before promotion', async () => {
    const revision = 'a'.repeat(40);
    const path = await service.createTemporaryPath('job');
    await writeFile(path, 'original');
    const original = await service.promote(
      path,
      '14',
      revision,
      sha256('original'),
    );
    await writeFile(path, 'changed');

    await expect(
      service.promote(path, '14', revision, sha256('expected')),
    ).rejects.toThrow('GApps package changed during validation');
    await expect(service.findVerified('14', revision)).resolves.toEqual(
      original,
    );
  });

  it('does not reuse the previous Framework override for a new recipe', async () => {
    const revision = 'c'.repeat(40);
    const temporary = await service.createTemporaryPath('job-3');
    await writeFile(temporary, 'legacy');
    await service.promote(
      temporary,
      '16',
      revision + '-gsf-compat-v1',
      sha256('legacy'),
    );
    const key = revision + '-android-generic-v1';
    await expect(service.findVerified('16', key)).resolves.toBeNull();
    await writeFile(temporary, 'current');
    const promoted = await service.promote(
      temporary,
      '16',
      key,
      sha256('current'),
    );
    await service.retainOnly('16', key);
    await expect(service.findVerified('16', key)).resolves.toEqual(promoted);
    await expect(
      service.findVerified('16', revision + '-gsf-compat-v1'),
    ).resolves.toBeNull();
  });
});
