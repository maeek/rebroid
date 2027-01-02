import { localHostId } from '@rebroid/core/contracts/host-values';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import {
  readRemoteDesktopOptions,
  type RemoteDesktopOptions,
} from '@rebroid/core/contracts/remote-desktops';

export const SAVED_SIGN_INS = Symbol('SAVED_SIGN_INS');

/** A remote connection and the computer it leads to. */
export interface SignInConnection {
  id: string;
  /** The host that connects: the same address behind another one is another computer. */
  hostId: string;
  protocol: RemoteDesktopProtocol;
  /** Null for the address that a machine's host finds. */
  host: string | null;
  port: number;
  /** As stored. An SSH command runs as whoever signs in. Null when nothing is stored. */
  options: Partial<RemoteDesktopOptions> | null;
}

/**
 * What a sign-in is chosen for: the computer, and with SSH the command that
 * runs there. From Rebroid's own host and without a command it is what was
 * stored before those counted.
 */
export const signInEndpointOf = ({
  hostId,
  protocol,
  host,
  port,
  options,
}: SignInConnection): string => {
  const command =
    protocol === 'ssh' ? readRemoteDesktopOptions(options).command : '';
  return JSON.stringify([
    protocol,
    host,
    port,
    ...(command ? [command] : []),
    // An object, so that no command looks like it.
    ...(hostId === localHostId ? [] : [{ hostId }]),
  ]);
};

/** A saved sign-in in plain form. Never log it or put it into an error. */
export interface OpenedSignIn {
  username: string;
  domain: string;
  password?: string;
  privateKey?: string;
  /** The OpenSSH certificate of the key. */
  certificate?: string;
  /** Without it, the person is asked for that of an encrypted key. */
  passphrase?: string;
}

/**
 * The saved sign-ins, for the modules that open remote connections. An account
 * only ever uses its own. Which one it uses is remembered for a computer and
 * not only for the connection: once the connection leads somewhere else or runs
 * another command, no sign-in is used until the account chooses one again.
 */
export interface SavedSignInsPort {
  /** Which sign-in the account uses on each of these connections, by the connection's id. */
  usedAt(
    userId: string,
    connections: readonly SignInConnection[],
  ): Promise<ReadonlyMap<string, string>>;
  /** Fails with 409 `saved_sign_in_missing` when it is not one of the account's. */
  assertOwned(userId: string, signInId: string | null): Promise<void>;
  /** Uses this sign-in on the connection from now on, or none. */
  use(
    userId: string,
    connection: SignInConnection,
    signInId: string | null,
  ): Promise<void>;
  /** The sign-in that the account uses on the connection. Null without one, and when the keyring does not open it. */
  open(
    userId: string,
    connection: SignInConnection,
  ): Promise<OpenedSignIn | null>;
  /** The connections are gone. */
  forget(connectionIds: readonly string[]): Promise<void>;
  /** Deletes the sign-ins of deleted accounts. */
  removeOwners(ownerUserIds: readonly string[]): Promise<void>;
}
