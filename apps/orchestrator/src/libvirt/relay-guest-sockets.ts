import type { Duplex } from 'node:stream';
import type { GuestSockets } from '@rebroid/libvirt-adapter';
import {
  LibvirtAdapterError,
  RDP_PORT,
} from '@rebroid/libvirt-adapter/contracts';
import {
  StreamRelayError,
  type StreamRelayErrorCode,
  type StreamRelayPort,
} from '../stream-relay/contracts/stream-relay.port';

/** The guest does not answer at this address; it may at another. */
const unreachableCodes: ReadonlySet<StreamRelayErrorCode> = new Set([
  'target_refused',
  'target_unreachable',
  'timeout',
  'upstream_refused',
]);

/** The guests of Rebroid's own host, through the stream relay: the orchestrator is not part of their networks. */
export class RelayGuestSockets implements GuestSockets {
  readonly transport = 'local';

  constructor(
    private readonly relay: Pick<StreamRelayPort, 'openRdp' | 'openRemote'>,
  ) {}

  /**
   * On another port than RDP's the relay treats the address like one a user
   * typed: a guest can make it up to lead to a container or the host.
   */
  async open(
    address: string,
    port: number,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    try {
      return await (port === RDP_PORT
        ? this.relay.openRdp(address, signal)
        : this.relay.openRemote(address, port, signal));
    } catch (error) {
      if (!(error instanceof StreamRelayError)) throw error;
      throw unreachableCodes.has(error.code)
        ? new LibvirtAdapterError(
            'ConnectionLost',
            undefined,
            'guest_unreachable',
          )
        : new LibvirtAdapterError('Failed', error.message);
    }
  }
}
