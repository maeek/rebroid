import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { receiveWebSnapshot } from './web-snapshot-receiver';

const boundary = 'rebroid-test-boundary';

function multipart(
  parts: Array<
    | { name: string; value: string }
    | { name: string; filename: string; content: string }
  >,
) {
  const chunks = parts.map((part) =>
    'filename' in part
      ? `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\nContent-Type: application/octet-stream\r\n\r\n${part.content}\r\n`
      : `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`,
  );
  const request = Readable.from([
    Buffer.from(`${chunks.join('')}--${boundary}--\r\n`),
  ]) as Readable & { headers: Record<string, string> };
  request.headers = {
    'content-type': `multipart/form-data; boundary=${boundary}`,
  };
  return request;
}

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-web-snapshot-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('receiveWebSnapshot', () => {
  it('stages the database, icons, MFA key and schema version', async () => {
    const snapshot = await receiveWebSnapshot(
      multipart([
        { name: 'webSchemaVersion', value: '7' },
        { name: 'mfaKey', value: 'mfa-secret' },
        { name: 'database', filename: 'web.sqlite', content: 'sqlite' },
        { name: 'icons', filename: 'device-1.png', content: 'png' },
        { name: 'icons', filename: 'device-2.webp', content: 'webp' },
      ]),
      directory,
    );

    expect(snapshot).toEqual({
      databasePath: join(directory, 'web.sqlite'),
      icons: [
        {
          name: 'device-1.png',
          path: join(directory, 'device-icons', 'device-1.png'),
        },
        {
          name: 'device-2.webp',
          path: join(directory, 'device-icons', 'device-2.webp'),
        },
      ],
      mfaKey: 'mfa-secret',
      schemaVersion: 7,
    });
    await expect(readFile(snapshot.databasePath, 'utf8')).resolves.toBe(
      'sqlite',
    );
    await expect(
      readFile(join(directory, 'device-icons', 'device-2.webp'), 'utf8'),
    ).resolves.toBe('webp');
  });

  it('refuses a snapshot without a database or schema version', async () => {
    await expect(
      receiveWebSnapshot(
        multipart([{ name: 'webSchemaVersion', value: '7' }]),
        directory,
      ),
    ).rejects.toThrow('database');
    await expect(
      receiveWebSnapshot(
        multipart([{ name: 'database', filename: 'web.sqlite', content: 'x' }]),
        join(directory, 'second'),
      ),
    ).rejects.toThrow('schema version');
  });

  it('refuses icon names that leave the icon directory', async () => {
    await expect(
      receiveWebSnapshot(
        multipart([
          { name: 'webSchemaVersion', value: '7' },
          { name: 'database', filename: 'web.sqlite', content: 'x' },
          { name: 'icons', filename: '..', content: 'x' },
        ]),
        directory,
      ),
    ).rejects.toThrow('icon');
    expect(await readdir(directory)).not.toContain('..');
  });
});
