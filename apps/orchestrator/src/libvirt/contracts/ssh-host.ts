export {
  authorizedKeyAddressPattern,
  sshUserPattern,
} from '@rebroid/libvirt-adapter/ssh';

/** How a host is reached over SSH, as an administrator gives it. */
export interface SshHostInput {
  name: string;
  address: string;
  /** Defaults to 22. */
  port?: number;
  username: string;
  /**
   * The host key's `SHA256:...` fingerprint, when it is known already.
   * Without one, the first connect pins whatever key the host presents.
   */
  hostKeyFingerprint?: string;
}

/** The key an administrator installs on an SSH host. */
export interface SshHostPublicKey {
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

/** An OpenSSH `SHA256:` host key fingerprint, as `ssh-keygen -lf` prints it. */
export const hostKeyFingerprintPattern = /^SHA256:[A-Za-z0-9+/]{43}$/;
