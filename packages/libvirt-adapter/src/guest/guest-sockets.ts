import { BlockList, isIP, type Socket } from 'node:net';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import type { Duplex } from 'node:stream';
import { connectSocket } from '../connection/connect-socket';
import { type OpenedGuest, RDP_PORT } from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { adapterLogger } from '../log';
import { isContainerAddress } from './container-bridges';

const logger = adapterLogger('LibvirtGuests');

/** The deadline for connecting to one address of a guest. */
export const GUEST_CONNECT_DEADLINE_MS = 5_000;

/** How the network of one host's guests is reached. */
export interface GuestSockets {
  readonly transport: OpenedGuest['transport'];
  /**
   * Connects to `port` of `address`, a literal IP address, within
   * `GUEST_CONNECT_DEADLINE_MS`. Fails with the signal's reason or a
   * `LibvirtAdapterError`: `guestUnreachable()` when the guest does not
   * answer there, so that its next address is tried; any other error ends the
   * search.
   */
  open(address: string, port: number, signal?: AbortSignal): Promise<Duplex>;
}

/** What a guest that does not answer at an address is reported as. */
export const guestUnreachable = (): LibvirtAdapterError =>
  new LibvirtAdapterError('ConnectionLost', undefined, 'guest_unreachable');

export const isGuestUnreachable = (error: unknown): boolean =>
  error instanceof LibvirtAdapterError && error.reason === 'guest_unreachable';

/** A failure as `openRdp` reports it: with its own reason for a guest that does not answer. */
export const rdpFailureOf = (error: unknown): unknown =>
  isGuestUnreachable(error)
    ? new LibvirtAdapterError(
        'ConnectionLost',
        undefined,
        'guest_rdp_unreachable',
      )
    : error;

const connectedToItself = (socket: Socket): boolean =>
  socket.localAddress === socket.remoteAddress;

const isOwnAddress = (
  address: string,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): boolean => {
  const own = new BlockList();
  for (const addresses of Object.values(interfaces)) {
    for (const { address: hostAddress, family } of addresses ?? []) {
      own.addAddress(hostAddress, family === 'IPv6' ? 'ipv6' : 'ipv4');
    }
  }
  return own.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
};

/** Guests in networks this process can reach itself. */
export class DirectGuestSockets implements GuestSockets {
  readonly transport = 'local';

  constructor(
    private readonly ownInterfaces = networkInterfaces,
    private readonly reachedItself = connectedToItself,
  ) {}

  async open(
    address: string,
    port: number,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    // A guest can claim an address of the host or of a container. On the RDP
    // port only the host's own are refused: little else answers there.
    const interfaces = this.ownInterfaces();
    if (
      isOwnAddress(address, interfaces) ||
      (port !== RDP_PORT && isContainerAddress(address, interfaces))
    ) {
      throw guestUnreachable();
    }
    let socket: Socket;
    try {
      socket = await connectSocket(
        { host: address, port, noDelay: true },
        GUEST_CONNECT_DEADLINE_MS,
        signal,
      );
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      // Without the message: it names the address.
      const cause = error instanceof Error ? error.cause : undefined;
      const code = (cause as NodeJS.ErrnoException | undefined)?.code;
      logger.debug(`A guest did not answer: ${code ?? 'timeout'}`);
      throw guestUnreachable();
    }
    // The interface list leaves out bridges without a carrier. A connection to
    // such an address of the host comes from that same address.
    if (this.reachedItself(socket)) {
      socket.destroy();
      throw guestUnreachable();
    }
    return socket;
  }
}
