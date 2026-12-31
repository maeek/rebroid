import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { once } from 'node:events';
import {
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from 'node:net';
import type { NetworkInterfaceInfo } from 'node:os';
import { DirectGuestSockets } from './guest-sockets';

const LOOPBACK = '127.0.0.1';

describe('DirectGuestSockets', () => {
  // The guest is on this machine, so its loopback address must not count as one of the host's here.
  const sockets = new DirectGuestSockets(
    () => ({}),
    () => false,
  );
  let guest: Server;
  let port: number;

  beforeAll(async () => {
    guest = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.pipe(socket);
    });
    guest.listen(0, LOOPBACK);
    await once(guest, 'listening');
    port = (guest.address() as AddressInfo).port;
  });

  afterAll(() => {
    guest.close();
  });

  it('connects and carries bytes', async () => {
    const stream = await sockets.open(LOOPBACK, port);
    stream.write('ping');
    const [chunk] = (await once(stream, 'data')) as [Buffer];
    expect(chunk.toString()).toBe('ping');
    stream.destroy();
  });

  it('is unreachable where nothing listens', async () => {
    const closed = createServer().listen(0, LOOPBACK);
    await once(closed, 'listening');
    const { port: unused } = closed.address() as AddressInfo;
    closed.close();
    await once(closed, 'close');

    await expect(sockets.open(LOOPBACK, unused)).rejects.toMatchObject({
      kind: 'ConnectionLost',
      reason: 'guest_unreachable',
    });
  });

  it('refuses a container of the host, except on the RDP port', async () => {
    const interfaces = {
      docker0: [
        { address: '172.17.0.1', family: 'IPv4', cidr: '172.17.0.1/16' },
      ] as NetworkInterfaceInfo[],
    };
    const guarded = new DirectGuestSockets(() => interfaces);
    const reason = new Error('dialled');
    const aborted = AbortSignal.abort(reason);
    await expect(
      guarded.open('172.17.0.2', 5900, aborted),
    ).rejects.toMatchObject({ reason: 'guest_unreachable' });
    // The abort shows that it went on to connect.
    await expect(guarded.open('172.17.0.2', 3389, aborted)).rejects.toBe(
      reason,
    );
    await expect(guarded.open('192.168.1.40', 5900, aborted)).rejects.toBe(
      reason,
    );
  });

  it('closes a connection to an address of the host that no interface showed', async () => {
    const reached = once(guest, 'connection');
    await expect(
      new DirectGuestSockets(() => ({})).open(LOOPBACK, port),
    ).rejects.toMatchObject({ reason: 'guest_unreachable' });
    const [connection] = (await reached) as [Socket];
    if (!connection.destroyed) await once(connection, 'close');
  });
});
