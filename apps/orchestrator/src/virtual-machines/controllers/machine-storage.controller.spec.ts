import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { MachineStorageService } from '../storage/machine-storage.service';
import { MachineStorageController } from './machine-storage.controller';

const url =
  '/virtual-machines/hosts/a/machines/a0000000-0000-4000-8000-000000000001/storage';
const headers = {
  'x-rebroid-vm-user': 'admin',
  'x-rebroid-vm-scope': 'all',
};
const expectedChainRevision = 'a'.repeat(64);
const destination = { path: '/images/copy.raw', format: 'raw' };

describe('machine storage routes', () => {
  let server: NestFastifyApplication;
  const storage = {
    startBlockJob: vi.fn(),
    createCheckpoint: vi.fn(),
    beginBackup: vi.fn(),
    freezeFilesystems: vi.fn(),
  };

  beforeEach(async () => {
    for (const method of Object.values(storage)) method.mockReset();
    storage.startBlockJob.mockResolvedValue(null);
    storage.createCheckpoint.mockResolvedValue({});
    storage.freezeFilesystems.mockResolvedValue(2);
    server = await serveControllers({
      controllers: [MachineStorageController],
      providers: [{ provide: MachineStorageService, useValue: storage }],
    });
  });

  afterEach(() => server.close());

  const post = (path: string, payload?: object) =>
    server.inject({ method: 'POST', url: `${url}/${path}`, headers, payload });

  it.each([
    [{ kind: 'pull', bandwidthMiBs: 0 }, { kind: 'pull' }],
    [
      { kind: 'rebase', bandwidthMiBs: 5 },
      { kind: 'rebase', base: null, bandwidthMiBs: 5 },
    ],
    [
      { kind: 'commit', base: 1, top: 3, expectedChainRevision },
      { kind: 'commit', active: false, base: 1, top: 3 },
    ],
    [
      { kind: 'commit', active: true, base: 1, expectedChainRevision },
      { kind: 'commit', active: true, base: 1 },
    ],
    [
      { kind: 'copy', destination },
      {
        kind: 'copy',
        destination: { type: 'file', ...destination },
        shallow: false,
        reuseExternal: false,
      },
    ],
  ])('starts the block job %j', async (body, request) => {
    const response = await post('disks/vda/job', body);
    expect(response.statusCode).toBe(200);
    expect(storage.startBlockJob.mock.lastCall?.slice(2)).toEqual([
      'vda',
      request,
      'expectedChainRevision' in body ? expectedChainRevision : undefined,
    ]);
  });

  it('leaves a blank description out of a checkpoint', async () => {
    const disks = [{ target: 'vda', include: true }];
    await post('checkpoints', { name: 'cp-1', description: ' ', disks });
    expect(storage.createCheckpoint.mock.lastCall?.[2]).toEqual({
      name: 'cp-1',
      disks,
    });
    await post('checkpoints', { name: 'cp-1', description: ' before ' });
    expect(storage.createCheckpoint.mock.lastCall?.[2]).toEqual({
      name: 'cp-1',
      description: 'before',
    });
  });
});
