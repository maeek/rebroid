/** What an admin supplies for a remote host. */
export interface RemoteHostInput {
  name: string;
  address: string;
  /** Defaults to 22. */
  port?: number;
  username: string;
  /** Defaults to true. */
  enabled?: boolean;
  /** Call connections, 1 to 4. Defaults to 3. */
  poolSize?: number;
  /**
   * The host key's `SHA256:...` fingerprint, when the admin already knows it.
   * Without one, the first connect pins whatever key the host presents.
   */
  hostKeyFingerprint?: string;
}

export type RemoteHostUpdate = Partial<RemoteHostInput>;

/**
 * The key an admin installs on the remote host. An object so that more forms
 * of it can be added without changing callers.
 */
export interface RemoteHostPublicKey {
  /** An OpenSSH public key line: `ssh-ed25519 AAAA...`. */
  publicKey: string;
  /**
   * A suggested `authorized_keys` line:
   * `restrict,port-forwarding,from="<addresses>",command="virt-ssh-helper qemu:///system" <key> rebroid-<name>`.
   * `from=` appears only when the request gave addresses.
   */
  authorizedKey: string;
  /**
   * Optional hardening: a suggested `sshd_config` `Match` block for the
   * host's SSH user. It keeps Unix-socket channels (consoles) open and closes
   * reverse forwards, X11 and the tty; local TCP forwarding stays open.
   */
  suggestedSshdConfig: string;
  /** True while this is a re-keyed key that has not connected yet; the old key stays in use until it does. */
  pending: boolean;
}

export interface PublicKeyOptions {
  /** Addresses for `from=`, as given by the admin. Never detected. */
  from?: string[];
}

const FINGERPRINT = /^SHA256:[A-Za-z0-9+/]{43}$/;

/** True for an OpenSSH `SHA256:` host key fingerprint, as `ssh-keygen -lf` prints it. */
export const isHostKeyFingerprint = (value: string): boolean =>
  FINGERPRINT.test(value);

const ADDRESS_PATTERN = /^[A-Za-z0-9.:*?/!_-]+$/;

/** True for an entry of an `authorized_keys` `from=` list: no quotes, commas or whitespace. */
export const isAuthorizedKeyAddress = (value: string): boolean =>
  ADDRESS_PATTERN.test(value);
