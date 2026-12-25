import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { ConsoleFailure } from '../../../console-sessions/console-failure';

/**
 * What a host's failure to connect to a server inside a guest means for the
 * session: a `ConsoleFailure` when the host says why there is no connection.
 * Any other error stays as it is and reads as a server that is unreachable.
 */
export const guestFailureOf = (error: unknown): unknown => {
  if (!(error instanceof LibvirtAdapterError)) return error;
  const { kind, reason } = error;
  // The run changed, or the machine is gone.
  if (
    kind === 'InvalidState' ||
    (kind === 'NotFound' && reason !== 'guest_address_unknown')
  ) {
    return new ConsoleFailure('machine_stopped');
  }
  return kind === 'Unsupported' || kind === 'Failed'
    ? new ConsoleFailure('upstream_failed')
    : error;
};
