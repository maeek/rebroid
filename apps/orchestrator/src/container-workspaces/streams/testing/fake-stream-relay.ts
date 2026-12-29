import type { WorkspaceInput } from '@rebroid/core/contracts/workspace-input';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { waitForOperation } from '../../../common/wait-for-operation';
import {
  StreamRelayError,
  type StreamRelayPort,
  type WorkspaceFolderEntry,
  type WorkspaceStreamTarget,
  type WorkspaceTokens,
} from '../../../stream-relay/contracts/stream-relay.port';
import { FakeSocket } from './fake-socket';

const never = new AbortController().signal;

/** The relay's client stops waiting when its signal aborts. */
const within = async (work: void | Promise<void>, signal = never) => {
  await waitForOperation(Promise.resolve(work), signal);
};

interface TokenWrite {
  target: WorkspaceStreamTarget;
  tokens: WorkspaceTokens;
}

/** The relay with the workspaces behind it, which open a stream only for a token of the last table they were given. */
export class FakeStreamRelay implements StreamRelayPort {
  installed = true;
  /** Every table a workspace took, oldest first. */
  readonly writes: TokenWrite[] = [];
  readonly streams: { address: string; token: string; socket: FakeSocket }[] =
    [];
  readonly uploads: {
    address: string;
    token: string;
    path: string;
    body: Buffer;
  }[] = [];
  /** The shared folders, by the address of the workspace and the path. */
  readonly folders = new Map<string, WorkspaceFolderEntry[]>();
  /** The files in them, likewise. */
  readonly files = new Map<string, Buffer>();
  /** The screens, by the address of the workspace. */
  readonly screens = new Map<string, Buffer>();
  /** What programs did on the screens, oldest first. */
  readonly inputs: { address: string; token: string; input: WorkspaceInput }[] =
    [];
  /** The master tokens that files and screens were read with. */
  readonly readWith: string[] = [];
  /** Runs before a table is taken. A throw is a write that failed. */
  beforeWrite: () => void | Promise<void> = () => undefined;
  /** Runs before a stream opens. */
  beforeOpen: () => void | Promise<void> = () => undefined;
  /** Runs before an input is done. */
  beforeInput: (input: WorkspaceInput) => void | Promise<void> = () =>
    undefined;
  /** Runs before an upload is read. */
  beforeUpload: () => void | Promise<void> = () => undefined;

  /** The table of the workspace at an address: the role of each token. */
  tokensAt(address: string) {
    const last = this.writes
      .filter(({ target }) => target.address === address)
      .at(-1);
    return Object.fromEntries(
      Object.entries(last?.tokens ?? {}).map(([token, { role }]) => [
        token,
        role,
      ]),
    );
  }

  async health() {
    return 'ok' as const;
  }

  async openRdp(): Promise<never> {
    throw new Error('No workspace speaks RDP.');
  }

  async openRemote(): Promise<never> {
    throw new Error('No workspace is a remote host.');
  }

  async setWorkspaceTokens(
    target: WorkspaceStreamTarget,
    tokens: WorkspaceTokens,
    signal?: AbortSignal,
  ) {
    await within(this.beforeWrite(), signal);
    this.writes.push({ target, tokens });
  }

  async openWorkspaceStream(
    address: string,
    token: string,
    signal?: AbortSignal,
  ) {
    await within(this.beforeOpen(), signal);
    if (!(token in this.tokensAt(address)))
      throw new StreamRelayError('upstream_refused');
    const socket = new FakeSocket();
    socket.pause();
    this.streams.push({ address, token, socket });
    return socket.webSocket;
  }

  async uploadToWorkspace(
    address: string,
    token: string,
    path: string,
    body: Readable,
    signal?: AbortSignal,
  ) {
    await within(this.beforeUpload(), signal);
    this.uploads.push({ address, token, path, body: await buffer(body) });
  }

  async screenshotOfWorkspace(target: WorkspaceStreamTarget) {
    return this.found(target, this.screens.get(target.address));
  }

  async sendInputToWorkspace(
    address: string,
    token: string,
    input: WorkspaceInput,
    signal?: AbortSignal,
  ) {
    await within(this.beforeInput(input), signal);
    this.inputs.push({ address, token, input });
  }

  async listWorkspaceFolder(target: WorkspaceStreamTarget, path: string) {
    return this.found(target, this.folders.get(`${target.address}/${path}`));
  }

  async openWorkspaceFile(target: WorkspaceStreamTarget, path: string) {
    const content = this.found(
      target,
      this.files.get(`${target.address}/${path}`),
    );
    return { bytes: content.length, body: Readable.from([content]) };
  }

  private found<T>({ masterToken }: WorkspaceStreamTarget, it?: T): T {
    this.readWith.push(masterToken);
    if (it === undefined) throw new StreamRelayError('not_found');
    return it;
  }
}
