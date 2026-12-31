import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../../feature-flags/testing/serve-controllers';
import type { BackupJobsRepository } from '../persistence/backup-jobs.repository';
import { BackupJobService } from '../services/backup-job.service';
import { BackupJobsController } from './backup-jobs.controller';

const requestedBy = { userId: 'admin', label: 'Ada' };

describe('BackupJobsController', () => {
  let server: NestFastifyApplication;
  let service: BackupJobService;
  const estimate = vi.fn();
  const createIfIdle = vi.fn(
    async (
      values: Parameters<BackupJobsRepository['createIfIdle']>[0],
    ): ReturnType<BackupJobsRepository['createIfIdle']> => ({
      ...values,
      status: 'queued',
      phase: 'awaiting_web_snapshot',
      bytesWritten: 0,
      fileName: null,
      error: null,
      stoppedDeviceIdsJson: '[]',
      skippedDevicesJson: '[]',
      notRestartedDevicesJson: '[]',
      createdAt: new Date('2026-12-13T10:00:00.000Z'),
      updatedAt: new Date('2026-12-13T10:00:00.000Z'),
      startedAt: null,
      completedAt: null,
    }),
  );

  beforeEach(async () => {
    vi.clearAllMocks();
    estimate.mockResolvedValue({
      estimatedBytes: 100,
      freeBytes: null,
      fits: true,
      configurationBytes: 100,
      uploads: { count: 0, sizeBytes: 0 },
    });
    const unused = {} as never;
    service = new BackupJobService(
      { findActive: async () => null, createIfIdle } as never,
      { directory: '/backups' } as never,
      { estimate } as never,
      unused,
      unused,
      { assertOpen: () => undefined } as never,
      { assertRoom: async () => undefined },
      unused,
    );
    server = await serveControllers({
      controllers: [BackupJobsController],
      providers: [
        {
          provide: BackupJobService,
          // Without the lifecycle hooks, which need a backups directory.
          useValue: {
            create: service.create.bind(service),
            estimate: service.estimate.bind(service),
          },
        },
      ],
    });
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    await server.close();
  });

  const post = (url: string, payload: object) =>
    server.inject({ method: 'POST', url: `/backups/${url}`, payload });

  it('includes uploads unless asked not to', async () => {
    const estimated = await post('estimate', {});
    expect(estimated.statusCode).toBe(200);
    expect(estimate).toHaveBeenLastCalledWith(true);
    await post('estimate', { includeUploads: false });
    expect(estimate).toHaveBeenLastCalledWith(false);

    for (const body of [{ requestedBy }, { requestedBy, options: {} }]) {
      const created = await post('jobs', body);
      expect(created.statusCode).toBe(201);
      expect(estimate).toHaveBeenLastCalledWith(true);
      expect(created.json()).toMatchObject({ ownerLabel: 'Ada' });
    }
  });

  it('refuses an unknown option for the request field it is in', async () => {
    const estimated = await post('estimate', { encryptEverything: true });
    expect(estimated.statusCode).toBe(400);
    expect(estimated.json()).toMatchObject({ fields: ['encryptEverything'] });

    const created = await post('jobs', {
      requestedBy,
      options: { encryptEverything: true },
    });
    expect(created.statusCode).toBe(400);
    expect(created.json()).toMatchObject({ fields: ['options'] });
    expect(createIfIdle).not.toHaveBeenCalled();
  });

  it('refuses to copy device data, which backups no longer hold', async () => {
    const created = await post('jobs', {
      requestedBy,
      options: { includeDeviceData: true },
    });
    expect(created.statusCode).toBe(400);
    expect(createIfIdle).not.toHaveBeenCalled();
  });

  it('refuses a passphrase of 11 characters with the code and words of the service', async () => {
    const refused = await post('jobs', {
      requestedBy,
      passphrase: 'eleven char',
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'validation',
      message: 'The passphrase must be at least 12 characters.',
      fields: ['passphrase'],
    });
    expect(createIfIdle).not.toHaveBeenCalled();

    const accepted = await post('jobs', {
      requestedBy,
      passphrase: 'twelve chars',
    });
    expect(accepted.statusCode).toBe(201);
    expect(accepted.body).not.toContain('twelve chars');
  });

  it('does not repeat a passphrase that is too long', async () => {
    const refused = await post('jobs', {
      requestedBy,
      passphrase: 'correct horse '.repeat(80),
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ fields: ['passphrase'] });
    expect(refused.body).not.toContain('correct horse');
  });
});
