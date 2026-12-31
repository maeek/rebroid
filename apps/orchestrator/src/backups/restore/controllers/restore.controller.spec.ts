import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../../feature-flags/testing/serve-controllers';
import { BACKUP_SETUP_ELIGIBILITY } from '../../contracts/backup-setup-eligibility.port';
import { RestorePreflightService } from '../preflight/restore-preflight.service';
import { RestoreService } from '../restore.service';
import { RestoreController } from './restore.controller';

const fileName = 'rebroid-backup-20261213T100000Z.zip';
const preflightId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const requestedBy = { userId: 'admin', label: 'Ada' };
const restore = {
  preflightId,
  keepCurrentDeviceData: true,
  entryPoint: 'console',
};

describe('RestoreController', () => {
  let server: NestFastifyApplication;
  const start = vi.fn();
  const request = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    start.mockResolvedValue({ id: preflightId, status: 'running', fileName });
    request.mockResolvedValue({ state: 'quiescing' });
    server = await serveControllers({
      controllers: [RestoreController],
      providers: [
        { provide: RestorePreflightService, useValue: { start } },
        { provide: RestoreService, useValue: { request } },
        { provide: BACKUP_SETUP_ELIGIBILITY, useValue: {} },
      ],
    });
  });

  afterEach(() => server.close());

  const post = (url: string, payload: object) =>
    server.inject({ method: 'POST', url: `/backups/restore${url}`, payload });

  it('starts a check with or without a passphrase and a requester', async () => {
    for (const body of [
      { fileName },
      { fileName, passphrase: 'short', requestedBy },
      { fileName, requestedBy: null },
    ]) {
      expect((await post('/preflights', body)).statusCode).toBe(201);
      expect(start).toHaveBeenLastCalledWith(body);
    }
  });

  it('does not repeat a refused passphrase', async () => {
    const refused = await post('/preflights', {
      fileName,
      passphrase: 'correct horse '.repeat(80),
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ fields: ['passphrase'] });
    expect(refused.body).not.toContain('correct horse');
    expect(start).not.toHaveBeenCalled();
  });

  it('restores from a check, with a requester when there is one', async () => {
    const accepted = await post('', { ...restore, requestedBy });
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toEqual({ state: 'quiescing' });
    expect(request).toHaveBeenLastCalledWith({ ...restore, requestedBy });

    expect((await post('', restore)).statusCode).toBe(202);
    expect(request).toHaveBeenLastCalledWith({ ...restore, requestedBy: null });
  });

  it('refuses a check that is not named by a UUID', async () => {
    const refused = await post('', { ...restore, preflightId: 'check-1' });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ fields: ['preflightId'] });
    expect(request).not.toHaveBeenCalled();
  });
});
