/**
 * The closed set of failures a libvirt call reports. Raw libvirt codes and
 * messages never leave the adapter; they go to the log only. `Denied` means
 * authentication or polkit refused; `HostUnavailable` means the host is not connected.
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

const reasonMessages: Partial<Record<LibvirtErrorReason, string>> = {
  host_busy: 'The request waited for other work on the host and was not run.',
  console_forwarding_refused: 'The host does not allow console forwarding.',
  guest_address_unknown: 'The address of the machine is not known.',
  guest_rdp_unreachable: 'The machine does not answer on the RDP port.',
  guest_unreachable: 'The machine does not answer on this port.',
  media_locked:
    'The guest still uses the disc. Eject it in the guest, then try again.',
  agent_outdated: 'The agent of the host has to be updated for this.',
  disk_image_unsafe:
    'The disk image refers to a file outside the storage pools of its host.',
  import_unreadable: 'The file is not a libvirt domain definition.',
  import_foreign:
    'The machine is for another processor architecture or another hypervisor.',
  import_refused: 'libvirt on the host refused the definition.',
};

/** What every libvirt operation of the adapter throws. The message is safe to show. */
export class LibvirtAdapterError extends Error {
  override name = 'LibvirtAdapterError';

  constructor(
    readonly kind: LibvirtErrorKind,
    message?: string,
    /** A fixed code that says why, when the kind alone does not. */
    readonly reason?: LibvirtErrorReason,
  ) {
    super(message ?? (reason && reasonMessages[reason]) ?? safeMessages[kind]);
  }
}

/**
 * Why a failure happened, when a caller reacts to it:
 * `host_busy` (`Timeout`): the call waited for other work until its deadline
 * and was never sent. `console_auth_unsupported` (`Unsupported`): the machine's VNC server asks for a security type other
 * than None or VNC Authentication. `console_forwarding_refused` (`Denied`):
 * the SSH host does not let the console channel open. `guest_address_unknown`
 * (`NotFound`): the host knows no usable address of the machine.
 * `guest_rdp_unreachable` (`ConnectionLost`): the machine does not answer on
 * the RDP port. `guest_unreachable` (`ConnectionLost`): it does not answer on
 * the port `openGuest` was asked for. `agent_outdated` (`Unsupported`): the
 * host's agent is from before this operation. `insufficient_space` (`InvalidState`): the
 * pool has less free space than an upload needs. `volume_exists`
 * (`InvalidState`): the pool already has a volume of that name.
 * `machine_exists` (`InvalidState`): the host already has a machine of that
 * name. `machine_running` (`InvalidState`): the machine must be shut off.
 * `media_locked` (`InvalidState`): the guest holds the tray of its CD drive
 * closed, because it uses the disc in it.
 * `disk_image_unsafe` (`Unsupported`): the image names a file outside the
 * host's storage pools, which a machine that uses it would read.
 * `import_unreadable` (`Unsupported`): an imported file is not a domain XML.
 * `import_foreign` (`Unsupported`): it is one that this host cannot run at
 * all. `import_refused` (`Unsupported`): libvirt refused to define it.
 */
export type LibvirtErrorReason =
  | 'host_busy'
  | 'console_auth_unsupported'
  | 'console_forwarding_refused'
  | 'guest_address_unknown'
  | 'guest_rdp_unreachable'
  | 'guest_unreachable'
  | 'agent_outdated'
  | 'insufficient_space'
  | 'volume_exists'
  | 'machine_exists'
  | 'machine_running'
  | 'media_locked'
  | 'disk_image_unsafe'
  | 'import_unreadable'
  | 'import_foreign'
  | 'import_refused';

/**
 * Whether a change that failed with `error` may have run on the host: the
 * answer was lost, or never waited for. Every other failure says it did not.
 */
export const mayHaveRun = (error: unknown): boolean =>
  !(error instanceof LibvirtAdapterError) ||
  error.kind === 'ConnectionLost' ||
  (error.kind === 'Timeout' && error.reason !== 'host_busy');
