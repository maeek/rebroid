import type { Duplex } from 'node:stream';
import type { GuestSockets } from '@rebroid/libvirt-adapter';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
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

  constructor(private readonly relay: Pick<StreamRelayPort, 'openRdp'>) {}

  /** The relay connects to the RDP port only, which is the one it is asked for. */
  async open(
    address: string,
    _port: number,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    try {
      return await this.relay.openRdp(address, signal);
    } catch (error) {
      if (!(error instanceof StreamRelayError)) throw error;
      throw unreachableCodes.has(error.code)
        ? new LibvirtAdapterError(
            'ConnectionLost',
            undefined,
            'guest_rdp_unreachable',
          )
        : new LibvirtAdapterError('Failed', error.message);
    }
  }
}
