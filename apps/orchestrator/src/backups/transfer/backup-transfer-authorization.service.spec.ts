import { ConfigService } from '@nestjs/config';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  BackupTransferAuthorizationService,
  backupTransferCredentials,
} from './backup-transfer-authorization.service';

const host = 'rebroid.example.com';
const cookie = 'theme=dark; __Secure-next-auth.session-token=abc';

describe('backupTransferCredentials', () => {
  it('forwards only session cookies and allows a download without Origin', () => {
    expect(
      backupTransferCredentials({ host, cookie }, { requireOrigin: false }),
    ).toEqual({ host, cookie: '__Secure-next-auth.session-token=abc' });
    expect(
      backupTransferCredentials({ host, cookie }, { requireOrigin: true }),
    ).toBeNull();
  });

  it('refuses a cross-site origin and a missing session', () => {
    expect(
      backupTransferCredentials(
        { host, cookie, origin: 'https://evil.example' },
        { requireOrigin: false },
      ),
    ).toBeNull();
    expect(
      backupTransferCredentials(
        { host, origin: `https://${host}`, cookie: 'theme=dark' },
        { requireOrigin: true },
      ),
    ).toBeNull();
    expect(
      backupTransferCredentials(
        { host, origin: `https://${host}`, cookie },
        { requireOrigin: true },
      ),
    ).toEqual({ host, cookie: '__Secure-next-auth.session-token=abc' });
  });
});

describe('BackupTransferAuthorizationService', () => {
  let server: Server;
  let seen: IncomingMessage | null;
  let status: number;

  beforeEach(async () => {
    seen = null;
    status = 200;
    server = createServer((request, response) => {
      seen = request;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ userId: 'admin', label: 'Admin' }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
  });
  afterEach(
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );

  const service = () =>
    new BackupTransferAuthorizationService({
      getOrThrow: (key: string) =>
        key === 'app.sharedSecret'
          ? 'shared'
          : `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    } as unknown as ConfigService);

  it('asks web with the session, the operation and the file', async () => {
    await expect(
      service().authorize(
        { host, cookie: 'next-auth.session-token=abc' },
        'download',
        { fileName: 'rebroid-backup-20261213T100000Z.zip', first: true },
      ),
    ).resolves.toEqual({ userId: 'admin', label: 'Admin' });
    expect(seen?.url).toBe(
      '/api/internal/backups/authorize?operation=download&file=rebroid-backup-20261213T100000Z.zip&first=1',
    );
    expect(seen?.headers).toMatchObject({
      cookie: 'next-auth.session-token=abc',
      'x-forwarded-host': host,
      'x-orchestrator-secret': 'shared',
    });
  });

  it('reports a stored upload to web for its audit log', async () => {
    let body = '';
    server.removeAllListeners('request');
    server.on('request', (request: IncomingMessage, response) => {
      seen = request;
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => response.writeHead(204).end());
    });

    await expect(
      service().recordUpload(
        { userId: 'admin', label: 'Admin' },
        { fileName: 'rebroid-backup-20261213T100000Z.zip', purpose: 'setup' },
      ),
    ).resolves.toBe(true);
    expect(seen?.method).toBe('POST');
    expect(seen?.url).toBe('/api/internal/backups/uploaded');
    expect(seen?.headers).toMatchObject({ 'x-orchestrator-secret': 'shared' });
    expect(JSON.parse(body)).toEqual({
      userId: 'admin',
      label: 'Admin',
      fileName: 'rebroid-backup-20261213T100000Z.zip',
      purpose: 'setup',
    });
  });

  it('denies when web refuses', async () => {
    status = 403;
    await expect(
      service().authorize({ host, cookie: 'x' }, 'upload'),
    ).resolves.toBeNull();
  });
});
