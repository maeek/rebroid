/**
 * The closed set of failures a libvirt call reports. Raw libvirt codes and
 * messages and SSH output never leave the adapter; they go to the log only.
 * `Denied` means authentication, polkit or the SSH key was refused;
 * `HostUnavailable` means the host is not connected.
 */
export type LibvirtErrorKind =
  | 'NotFound'
  | 'InvalidState'
  | 'Unsupported'
  | 'ConnectionLost'
  | 'Timeout'
  | 'Denied'
  | 'HostUnavailable'
  | 'Failed';

const safeMessages: Readonly<Record<LibvirtErrorKind, string>> = {
  NotFound: 'The object was not found on the host.',
  InvalidState: 'The object is not in a state that allows this action.',
  Unsupported: 'The host does not support this operation.',
  ConnectionLost: 'The connection to the host was lost.',
  Timeout: 'The host did not answer in time.',
  Denied: 'The host refused the request.',
  HostUnavailable: 'The host is not connected.',
  Failed: 'The host could not complete the operation.',
};

/** What every libvirt operation of the adapter throws. The message is safe to show. */
export class LibvirtAdapterError extends Error {
  override name = 'LibvirtAdapterError';

  constructor(
    readonly kind: LibvirtErrorKind,
    message: string = safeMessages[kind],
  ) {
    super(message);
  }
}
