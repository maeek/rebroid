import type { HostId, HostState, HostSummary } from './libvirt-host';
import type {
  PublicKeyOptions,
  RemoteHostInput,
  RemoteHostPublicKey,
  RemoteHostUpdate,
} from './remote-host';

/** Injection token for the hosts port. The adapter binds it with `useExisting`. */
export const LIBVIRT_HOSTS = Symbol('LIBVIRT_HOSTS');

/**
 * What the domain and platform contributions know about libvirt hosts. This
 * is the read side plus the admin operations on remote hosts. The admin
 * operations throw `LibvirtAdapterError`: `NotFound` for an unknown host,
 * `Unsupported` for an operation the local host does not have.
 */
export interface LibvirtHostsPort {
  /** Every host with its current state, from memory. Never touches a host. */
  list(): HostSummary[];
  /**
   * Notifies on every state change of any host, including a host turning
   * `disabled` when the feature is turned off. Returns a function that stops it.
   */
  subscribe(listener: (hostId: HostId, state: HostState) => void): () => void;

  /** Creates a remote host with a new Ed25519 key. The public key is returned here and on request. */
  create(input: RemoteHostInput): Promise<HostSummary & RemoteHostPublicKey>;
  update(hostId: HostId, input: RemoteHostUpdate): Promise<HostSummary>;
  /** Pins the host key the admin confirmed and reconnects. */
  acceptHostKey(hostId: HostId, fingerprint: string): Promise<void>;
  /**
   * Connects to the host now instead of after the retry wait, and returns the
   * host once that attempt ended. A host that is disabled or connected is
   * returned as it is.
   */
  reconnect(hostId: HostId): Promise<HostSummary>;
  /** Closes the host's connections and deletes its record. */
  remove(hostId: HostId): Promise<void>;
  /** The public half of the host's newest key. The private key is never available. */
  getPublicKey(
    hostId: HostId,
    options?: PublicKeyOptions,
  ): Promise<RemoteHostPublicKey>;
  /**
   * Generates a new key pair and returns its public key. The old key stays in
   * use until a connect with the new one succeeds.
   */
  rekey(
    hostId: HostId,
    options?: PublicKeyOptions,
  ): Promise<RemoteHostPublicKey>;
}
