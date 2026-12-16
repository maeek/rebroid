import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TcpTestTransport } from '../testing/tcp-test-transport';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { ConnectDeadlineError } from './host-reasons';
import {
  defaultHostTransports,
  openClient,
  type HostTransport,
} from './host-transport';

/** A daemon that accepts connections and never answers the handshake. */
const listenSilent = async (
  target: number | string,
): Promise<{ server: Server; sockets: Socket[]; closed: Promise<void>[] }> => {
  const sockets: Socket[] = [];
  const closed: Promise<void>[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    closed.push(new Promise((resolve) => socket.once('close', resolve)));
    socket.on('error', () => undefined);
    // Read, so the daemon side notices the client hanging up.
    socket.resume();
  });
  await new Promise<void>((resolve) => {
    if (typeof target === 'string') server.listen(target, resolve);
    else server.listen(target, '127.0.0.1', resolve);
  });
  return { server, sockets, closed };
};

const stopServer = (server: Server) =>
  new Promise<void>((resolve) => server.close(() => resolve()));

const untilConnected = async (sockets: Socket[]) => {
  for (let i = 0; i < 100 && sockets.length === 0; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(sockets).toHaveLength(1);
};

describe.each([
  ['the local socket transport', 'unix'],
  ['the test TCP transport', 'tcp'],
] as const)('%s with a daemon that never answers', (_name, kind) => {
  let dir: string;
  let daemon: Awaited<ReturnType<typeof listenSilent>>;
  let transport: HostTransport;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rb-lv-'));
    if (kind === 'unix') {
      daemon = await listenSilent(join(dir, 'libvirt-sock'));
      transport = defaultHostTransports(
        dir,
        {} as never,
      )({ kind: 'local' } as LibvirtHost);
    } else {
      daemon = await listenSilent(0);
      const address = daemon.server.address() as { port: number };
      transport = new TcpTestTransport({
        host: '127.0.0.1',
        port: address.port,
      });
    }
  });

  afterEach(async () => {
    daemon.sockets.forEach((socket) => socket.destroy());
    await stopServer(daemon.server);
    await rm(dir, { recursive: true, force: true });
  });

  it('closes the socket when the connect deadline passes', async () => {
    const opening = openClient(transport, {}, 150);
    const failure = opening.catch((error: unknown) => error);
    await untilConnected(daemon.sockets);
    await expect(failure).resolves.toBeInstanceOf(ConnectDeadlineError);
    // The daemon sees the socket close: nothing is left open.
    await Promise.all(daemon.closed);
  });

  it('closes the socket when the host is disabled mid-connect', async () => {
    const stop = new AbortController();
    const failure = openClient(transport, {}, 60_000, stop.signal).catch(
      (error: unknown) => error,
    );
    await untilConnected(daemon.sockets);
    const reason = new Error('host disabled');
    stop.abort(reason);
    await expect(failure).resolves.toBe(reason);
    await Promise.all(daemon.closed);
  });
});
