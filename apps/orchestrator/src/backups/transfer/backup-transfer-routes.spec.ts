import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { BackupArchiveWriter } from '../archive/backup-archive-writer';
import { DEFAULT_BACKUP_OPTIONS } from '../archive/backup-options';
import {
  manifestJson,
  releasedManifest,
} from '../archive/testing/released-formats';
import { BackupFilesService } from '../files/backup-files.service';
import type { BackupTransferOperation } from './backup-transfer-authorization.service';
import { registerBackupTransferRoutes } from './backup-transfer-routes';

const host = 'rebroid.example.com';
const session = { cookie: 'next-auth.session-token=abc', host };
const upload = {
  ...session,
  origin: `https://${host}`,
  'x-rebroid-backup-upload': '1',
  'content-type': 'application/octet-stream',
};
const name = 'rebroid-backup-20261213T100000Z.zip';
const content = Buffer.from('0123456789');

let directory: string;
let fastify: FastifyInstance;
let allowed: boolean;
let empty: boolean;
let authorized: Array<[BackupTransferOperation, string | undefined, boolean?]>;
let recordedUploads: Array<{
  identity: { userId: string; label: string };
  fileName: string;
  purpose: string;
}>;
let files: BackupFilesService;

async function backupArchive() {
  const path = join(directory, 'source.zip');
  const writer = await BackupArchiveWriter.create(path);
  await writer.addEntry('secrets.sealed', Buffer.from('sealed'), {
    compression: 'store',
  });
  const manifest = releasedManifest({
    rebroidVersion: 'v0.8.0',
    createdAt: '2026-12-13T10:00:00.000Z',
    web: { schemaVersion: 7 },
    orchestrator: { migrations: [] },
    options: DEFAULT_BACKUP_OPTIONS,
    secrets: {
      entry: 'secrets.sealed',
      protection: 'passphrase',
      contents: [],
      kdf: { name: 'scrypt', N: 1024, r: 8, p: 1, salt: 'c2FsdA==' },
      cipher: 'aes-256-gcm',
    },
    entries: [...writer.entries],
    apks: [],
    volumes: [],
    skippedDevices: [],
  });
  await writer.addEntry('manifest.json', manifestJson(manifest), {
    compression: 'deflate',
  });
  await writer.finish();
  return readFile(path);
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-backup-transfer-'));
  allowed = true;
  empty = true;
  authorized = [];
  recordedUploads = [];
  files = new BackupFilesService({
    getOrThrow: () => join(directory, 'backups'),
  } as never);
  await files.prepareDirectory();
  await writeFile(join(directory, 'backups', name), content);
  fastify = Fastify();
  await registerBackupTransferRoutes(fastify, {
    authorization: {
      authorize: async (_credentials, operation, download) => {
        authorized.push(
          download
            ? [operation, download.fileName, download.first]
            : [operation, undefined],
        );
        return allowed ? { userId: 'admin', label: 'Admin' } : null;
      },
      recordUpload: async (identity, upload) => {
        recordedUploads.push({ identity, ...upload });
        return true;
      },
    },
    files,
    admission: new InstanceAdmissionService(),
    setupEligibility: {
      check: async () => ({
        empty,
        reasons: empty ? [] : ['The instance has 1 device.'],
      }),
    },
  });
  await fastify.ready();
});

afterEach(async () => {
  await fastify.close();
  await rm(directory, { recursive: true, force: true });
});

const download = (headers: Record<string, string> = {}, fileName = name) =>
  fastify.inject({
    method: 'GET',
    url: `/backups/transfer/files/${fileName}`,
    headers: { ...session, ...headers },
  });

describe('backup download', () => {
  it('sends the whole file as an attachment after web authorizes it', async () => {
    const response = await download();

    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toEqual(content);
    expect(response.headers).toMatchObject({
      'accept-ranges': 'bytes',
      'content-length': '10',
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    });
    expect(response.headers.etag).toBeDefined();
    expect(authorized).toEqual([['download', name, true]]);
  });

  it('tells web which request starts a download, so it is audited once', async () => {
    await download({ range: 'bytes=0-4' });
    await download({ range: 'bytes=5-' });

    expect(authorized).toEqual([
      ['download', name, true],
      ['download', name, false],
    ]);
  });

  it('resumes from a byte range', async () => {
    const response = await download({ range: 'bytes=4-' });

    expect(response.statusCode).toBe(206);
    expect(response.payload).toBe('456789');
    expect(response.headers['content-range']).toBe('bytes 4-9/10');
    expect(response.headers['content-length']).toBe('6');
  });

  it('sends the whole file when If-Range no longer matches', async () => {
    const response = await download({
      range: 'bytes=4-',
      'if-range': '"stale"',
    });
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toEqual(content);
  });

  it('refuses a range past the end', async () => {
    const response = await download({ range: 'bytes=10-' });
    expect(response.statusCode).toBe(416);
    expect(response.headers['content-range']).toBe('bytes */10');
  });

  it('refuses without a session or when web denies', async () => {
    expect(
      (
        await fastify.inject({
          method: 'GET',
          url: `/backups/transfer/files/${name}`,
          headers: { host },
        })
      ).statusCode,
    ).toBe(403);
    allowed = false;
    expect((await download()).statusCode).toBe(403);
  });

  it('answers 404 for other names and missing files', async () => {
    expect((await download({}, 'restore-pending.json')).statusCode).toBe(404);
    expect(
      (await download({}, 'rebroid-backup-20200101T000000Z.zip')).statusCode,
    ).toBe(404);
    expect(authorized).toEqual([
      ['download', 'rebroid-backup-20200101T000000Z.zip', true],
    ]);
  });
});

describe('backup upload', () => {
  const send = (
    payload: Buffer,
    headers: Record<string, string> = upload,
    purpose = 'console',
  ) =>
    fastify.inject({
      method: 'POST',
      url: `/backups/transfer/upload?purpose=${purpose}`,
      headers,
      payload,
    });

  it('stores an uploaded backup under its own backup name', async () => {
    const response = await send(await backupArchive(), {
      ...upload,
      'x-rebroid-backup-name': 'rebroid-backup-20250101T000000Z.zip',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      fileName: 'rebroid-backup-20250101T000000Z.zip',
      manifest: { rebroidVersion: 'v0.8.0' },
    });
    expect(authorized).toEqual([['upload', undefined]]);
    expect(await readdir(join(directory, 'backups'))).toContain(
      'rebroid-backup-20250101T000000Z.zip',
    );
    expect(recordedUploads).toEqual([
      {
        identity: { userId: 'admin', label: 'Admin' },
        fileName: 'rebroid-backup-20250101T000000Z.zip',
        purpose: 'console',
      },
    ]);
  });

  it('refuses a file that is not a backup', async () => {
    const response = await send(Buffer.from('nope'));
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'backup_file_invalid' });
    expect(recordedUploads).toEqual([]);
  });

  it('requires the upload header, a same-origin session and web authorization', async () => {
    const archive = await backupArchive();
    const without = (header: keyof typeof upload) =>
      Object.fromEntries(
        Object.entries(upload).filter(([name]) => name !== header),
      );
    expect(
      (await send(archive, without('x-rebroid-backup-upload'))).statusCode,
    ).toBe(400);
    const withoutOrigin = without('origin');
    expect((await send(archive, withoutOrigin)).statusCode).toBe(403);
    allowed = false;
    expect((await send(archive)).statusCode).toBe(403);
  });

  it('authorizes a setup upload as such and refuses it once the instance has state', async () => {
    const archive = await backupArchive();
    expect((await send(archive, upload, 'setup')).statusCode).toBe(201);
    expect(authorized).toEqual([['setup-upload', undefined]]);
    empty = false;
    const refused = await send(archive, upload, 'setup');
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'backup_setup_ineligible' });
    expect((await send(archive, upload, 'other')).statusCode).toBe(400);
  });
});
