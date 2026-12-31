import { describe, it, expect, afterAll, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectUnixSocket } from './connect-unix-socket';

describe('connectUnixSocket', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rb-'));
  const servers: Server[] = [];

  afterAll(() => {
    for (const server of servers) server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const listen = (name: string): Promise<string> =>
    new Promise((resolve) => {
      const path = join(dir, name);
      const server = createServer((socket) => socket.end('hi')).listen(
        path,
        () => resolve(path),
      );
      servers.push(server);
    });

  it('connects and carries bytes', async () => {
    const socket = await connectUnixSocket(await listen('a'), 1_000);
    const received = await new Promise<string>((resolve) =>
      socket.once('data', (chunk) => resolve(String(chunk))),
    );
    expect(received).toBe('hi');
    socket.destroy();
  });

  it('is ConnectionLost for a missing socket', async () => {
    await expect(
      connectUnixSocket(join(dir, 'missing'), 1_000),
    ).rejects.toMatchObject({
      name: 'LibvirtAdapterError',
      kind: 'ConnectionLost',
    });
  });

  it('is ConnectionLost for a path that is not a socket', async () => {
    await expect(connectUnixSocket(dir, 1_000)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
  });

  it('rejects with the reason of an aborted signal', async () => {
    const reason = new Error('stop');
    await expect(
      connectUnixSocket(await listen('b'), 1_000, AbortSignal.abort(reason)),
    ).rejects.toBe(reason);
  });

  it('is a Timeout when the deadline passes first', async () => {
    vi.useFakeTimers();
    try {
      // A zero deadline fires before the connection can complete.
      const attempt = connectUnixSocket(await listen('c'), 0);
      vi.advanceTimersByTime(1);
      await expect(attempt).rejects.toMatchObject({ kind: 'Timeout' });
    } finally {
      vi.useRealTimers();
    }
  });
});
