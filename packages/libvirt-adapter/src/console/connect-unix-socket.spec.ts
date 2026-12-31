import { describe, it, expect, afterAll } from 'vitest';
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
});
