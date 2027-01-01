import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExternalAutomationOperation } from '@rebroid/core/android/android-device';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';

const shell = {
  operation: 'shell',
  command: 'id',
  timeoutMs: 1_000,
} as const;
const pull = { operation: 'pullFile', path: '/sdcard/a' } as const;

describe('operations over the device broker', () => {
  let answer: { status: number; body: unknown };
  let received: { url?: string; headers: IncomingHttpHeaders; body: string };
  const broker = createServer((request, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      received = {
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString(),
      };
      response
        .writeHead(answer.status, { 'content-type': 'application/json' })
        .end(JSON.stringify(answer.body));
    });
  });
  let client: ExternalAdbBrokerClient;

  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      broker.listen(0, '127.0.0.1', resolve),
    );
    const { port } = broker.address() as AddressInfo;
    const settings: Record<string, string> = {
      'app.externalAdb.brokerUrl': `http://127.0.0.1:${port}`,
      'app.externalAdb.brokerSecret': 'secret',
    };
    client = new ExternalAdbBrokerClient(
      { get: (key: string) => settings[key] } as never,
      {} as never,
      {} as never,
    );
  });
  afterAll(() => new Promise((resolve) => broker.close(resolve)));

  const automate = (operation: ExternalAutomationOperation) =>
    client.automate('device', 'attachment', operation, z.unknown());

  it('sends an APK as a file of a known size', async () => {
    answer = { status: 200, body: { installed: true, reason: null } };
    const folder = await mkdtemp(join(tmpdir(), 'rebroid-broker-'));
    try {
      const path = join(folder, 'app.apk');
      await writeFile(path, 'an apk');
      await expect(
        client.installApk('device', 'attachment', path, 5_000),
      ).resolves.toEqual({ installed: true, reason: null });
    } finally {
      await rm(folder, { recursive: true });
    }
    expect(received).toMatchObject({
      url: '/rebroid/external-adb/devices/device/attachments/attachment/automation/apk?timeoutMs=5000',
      headers: {
        'content-type': 'application/vnd.android.package-archive',
        'content-length': '6',
      },
      body: 'an apk',
    });
  });

  it.each([
    [400, { message: 'Unsupported external Android operation.' }],
    [404, { message: 'Cannot POST /rebroid/external-adb/devices' }],
  ])(
    'says that an earlier broker has to be updated (%s)',
    async (status, body) => {
      answer = { status, body };
      await expect(automate(shell)).rejects.toMatchObject({
        status: 409,
        response: { code: 'external_adb_broker_outdated' },
        cause: { outcome: 'failed' },
      });
    },
  );

  it.each([
    ['a command', shell, 'uncertain'],
    ['a read', pull, 'failed'],
  ] as const)(
    'says whether %s that ran out of time may have run',
    async (_what, operation, outcome) => {
      const message = 'adb command timed out after 1000ms.';
      answer = { status: 500, body: { code: 'adb_timed_out', message } };
      await expect(automate(operation)).rejects.toMatchObject({
        status: 409,
        message,
        cause: { outcome, timedOut: true },
      });
    },
  );

  it('repeats what Android said, and nothing about the broker itself', async () => {
    const message = 'adb command failed with exit code 1: cat: /sdcard/a: No';
    answer = { status: 500, body: { message } };
    await expect(automate(pull)).rejects.toThrow(message);
    answer = { status: 500, body: { message: 'ENOSPC: /tmp/x' } };
    await expect(automate(pull)).rejects.toMatchObject({
      status: 503,
      message: 'External ADB is unavailable.',
    });
  });
});
