import type {
  RemoteDesktopProblem,
  RemoteDesktopProtocol,
} from '@rebroid/core/contracts/remote-desktop-values';
import type { WorkspaceInput } from '@rebroid/core/contracts/workspace-input';
import type { Duplex, Readable } from 'node:stream';
import type { WebSocket } from 'ws';

export const STREAM_RELAY = Symbol('STREAM_RELAY');

/** Why the relay did not do what it was asked. */
export type StreamRelayErrorCode =
  /** This deployment has no relay. */
  | 'not_installed'
  /** The address is not one the relay connects to. */
  | 'target_refused'
  | 'target_unreachable'
  /** The target did not answer in time. */
  | 'timeout'
  /** The relay has no place for another stream. */
  | 'busy'
  /** The workspace refused the request, or the relay refused its content. */
  | 'upstream_refused'
  /** The workspace has no such file or folder, no screen yet, or takes no input from programs. */
  | 'not_found'
  /** The relay itself does not answer, or does not serve this orchestrator. */
  | 'unavailable';

/** Names neither an address nor a token. */
export class StreamRelayError extends Error {
  /** What else the relay knows about a computer that it did not connect to. */
  readonly problem?: RemoteDesktopProblem;

  constructor(
    readonly code: StreamRelayErrorCode,
    options?: ErrorOptions & { problem?: RemoteDesktopProblem },
  ) {
    super(`The stream relay failed: ${options?.problem ?? code}.`, options);
    this.name = 'StreamRelayError';
    this.problem = options?.problem;
  }
}

/** Such a failure says nothing about the computer that was to be reached. */
export const isRelayDown = (error: unknown): boolean =>
  error instanceof StreamRelayError &&
  (error.code === 'unavailable' || error.code === 'not_installed');

export type StreamRelayHealth = 'ok' | 'unavailable' | 'not-installed';

export interface WorkspaceStreamTarget {
  address: string;
  masterToken: string;
}

/**
 * The session tokens of a workspace, and what each may do there. While one
 * `holdsInput`, no other stream can use the mouse and keyboard.
 */
export type WorkspaceTokens = Record<
  string,
  { role: 'controller' | 'viewer'; holdsInput?: true }
>;

export interface WorkspaceFolderEntry {
  name: string;
  isFolder: boolean;
  bytes: number | null;
  /** By the clock of the workspace: ISO 8601 without a time zone. */
  modified: string;
}

export interface WorkspaceFileContent {
  /** Null when the workspace does not say. */
  bytes: number | null;
  /** Fails when the workspace or the relay breaks off. Destroy it to stop. */
  body: Readable;
}

/**
 * Reaches virtual machines, container workspaces and the hosts users chose,
 * whose networks the orchestrator is not part of. Except for `health`, every call fails with a
 * `StreamRelayError` or with the reason of its signal, which counts until the
 * call has settled. The caller owns what it is given and closes it.
 */
export interface StreamRelayPort {
  readonly installed: boolean;
  health(signal?: AbortSignal): Promise<StreamRelayHealth>;
  /** A connection to the RDP port of a guest at a literal IP address. */
  openRdp(address: string, signal?: AbortSignal): Promise<Duplex>;
  /**
   * A connection to `port` (1 to 65535) of `host`, a name or a literal IP
   * address that a user chose. The relay looks the name up and checks every
   * address: `target_refused` when none is allowed or the name is unknown,
   * `target_unreachable` when none connected. The `problem` says which.
   * With `ssh` as the protocol that a person chose for an address they typed,
   * it may be Rebroid's own server, at the port that an administrator allows.
   */
  openRemote(
    host: string,
    port: number,
    signal?: AbortSignal,
    protocol?: RemoteDesktopProtocol,
  ): Promise<Duplex>;
  /** Replaces all session tokens the workspace accepts. */
  setWorkspaceTokens(
    target: WorkspaceStreamTarget,
    tokens: WorkspaceTokens,
    signal?: AbortSignal,
  ): Promise<void>;
  /**
   * The workspace's stream, open and paused, so that no message is lost.
   * Listen to it, then call `resume()`.
   */
  openWorkspaceStream(
    address: string,
    token: string,
    signal?: AbortSignal,
  ): Promise<WebSocket>;
  /**
   * Streams `body` to the percent-encoded `path` in the workspace. The call
   * also fails with the error of `body`, and never destroys it.
   */
  uploadToWorkspace(
    address: string,
    token: string,
    path: string,
    body: Readable,
    signal?: AbortSignal,
  ): Promise<void>;
  /** A PNG of the workspace's screen, which the workspace made: do not trust it. */
  screenshotOfWorkspace(
    target: WorkspaceStreamTarget,
    signal?: AbortSignal,
  ): Promise<Buffer>;
  /**
   * Does one input on the workspace's screen, with the token that its
   * container was started with for this. Resolves when it is done. After
   * `timeout`, `unavailable` and an aborted signal it may still have happened.
   */
  sendInputToWorkspace(
    address: string,
    inputToken: string,
    input: WorkspaceInput,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Folders first, then by name. An empty path is the folder that the workspace serves files from. */
  listWorkspaceFolder(
    target: WorkspaceStreamTarget,
    path: string,
    signal?: AbortSignal,
  ): Promise<WorkspaceFolderEntry[]>;
  openWorkspaceFile(
    target: WorkspaceStreamTarget,
    path: string,
    signal?: AbortSignal,
  ): Promise<WorkspaceFileContent>;
}
