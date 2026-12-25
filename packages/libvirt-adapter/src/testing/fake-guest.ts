import { createServer, type AddressInfo, type Server } from 'node:net';
import { PassThrough, type Duplex } from 'node:stream';
import { connectSocket } from '../connection/connect-socket';
import type { MachineRef } from '../contracts/libvirt-host';
import {
  GUEST_CONNECT_DEADLINE_MS,
  type GuestSockets,
  guestUnreachable,
} from '../guest/guest-sockets';

/** What a factory is asked for: the guest a session wants to reach. */
interface GuestEndpointRequest {
  ref: MachineRef;
  runId: number;
  address: string;
  port: number;
}

/**
 * Makes the stream to a port of a fake machine's guest (the consumer's end). Throw
 * `guestUnreachable()` for a guest that does not answer.
 */
export type GuestEndpointFactory = (
  request: GuestEndpointRequest,
) => Duplex | Promise<Duplex>;

/** The default endpoint: it sends back what it gets. */
export const echoEndpoint: GuestEndpointFactory = () => new PassThrough();

/**
 * Guests by address, each with a TCP echo behind every port. An address
 * nobody listens on is unreachable.
 */
export class FakeGuests implements GuestSockets {
  readonly transport = 'local';
  /** Every `address:port` that was tried, in order. */
  readonly tried: string[] = [];
  readonly #servers = new Map<string, Server>();

  async listen(address: string): Promise<void> {
    const server = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.pipe(socket);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    this.#servers.set(address, server);
  }

  async open(
    address: string,
    port: number,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    this.tried.push(`${address}:${port}`);
    const server = this.#servers.get(address);
    if (!server) throw guestUnreachable();
    const { port: actual } = server.address() as AddressInfo;
    return connectSocket(
      { host: '127.0.0.1', port: actual },
      GUEST_CONNECT_DEADLINE_MS,
      signal,
    );
  }

  /** Nobody listens any more. */
  close(): void {
    for (const server of this.#servers.values()) server.close();
    this.#servers.clear();
    this.tried.length = 0;
  }
}
