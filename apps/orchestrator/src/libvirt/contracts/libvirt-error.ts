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
    /** A fixed code that says why, when the kind alone does not. */
    readonly reason?: LibvirtErrorReason,
  ) {
    super(message);
  }
}

/**
 * Why a failure happened, when a caller reacts to it:
 * `console_forwarding_refused` (`Denied`): the host's sshd refused the
 * Unix-socket channel a console needs. `console_auth_unsupported`
 * (`Unsupported`): the machine's VNC server asks for a security type other
 * than None or VNC Authentication. `insufficient_space` (`InvalidState`): the
 * pool has less free space than an upload needs. `volume_exists`
 * (`InvalidState`): the pool already has a volume of that name.
 * `machine_exists` (`InvalidState`): the host already has a machine of that
 * name. `machine_running` (`InvalidState`): the machine must be shut off.
 */
export type LibvirtErrorReason =
  | 'console_forwarding_refused'
  | 'console_auth_unsupported'
  | 'insufficient_space'
  | 'volume_exists'
  | 'machine_exists'
  | 'machine_running';
