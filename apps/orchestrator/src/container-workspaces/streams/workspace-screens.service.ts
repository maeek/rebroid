import { HttpException, Inject, Injectable } from '@nestjs/common';
import { AgentLinkError, OperationFailedError } from '@rebroid/agent-protocol';
import { workspaceHostErrorSchema } from '@rebroid/core/container-workspaces/agent-operations';
import { localHostId } from '@rebroid/core/contracts/host-values';
import type { WorkspaceInput } from '@rebroid/core/contracts/workspace-input';
import { RelayError } from '@rebroid/core/relay/relay-error';
import { sendBody } from '@rebroid/core/relay/send-body';
import { WorkspaceClient } from '@rebroid/core/relay/workspace-client';
import type { Readable } from 'node:stream';
import { WebSocket } from 'ws';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
  type WorkspaceFileContent,
  type WorkspaceFolderEntry,
  type WorkspaceStreamTarget,
  type WorkspaceTokens,
} from '../../stream-relay/contracts/stream-relay.port';
import {
  fileIn,
  folderIn,
  screenshotIn,
} from '../../stream-relay/contracts/workspace-answers';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';

/** The Selkies server of a running workspace: where it is, and the token that rules it. */
export interface WorkspaceScreenTarget extends WorkspaceStreamTarget {
  workspaceId: string;
  hostId: string;
}

const answerWithinMs = 20_000;
/** The agent knows the address itself. This one only fills the header that names a host. */
const behindAgent = 'workspace.rebroid.internal';
const never = new AbortController().signal;

const relayErrorOf = (error: unknown): unknown => {
  if (error instanceof RelayError)
    return new StreamRelayError(error.code, { cause: error });
  if (error instanceof AgentLinkError)
    return new StreamRelayError(
      error.kind === 'timeout' ? 'timeout' : 'target_unreachable',
      { cause: error },
    );
  if (error instanceof OperationFailedError) {
    const failure = workspaceHostErrorSchema.safeParse(error.wire).data;
    return new StreamRelayError(
      failure?.code === 'timeout' ? 'timeout' : 'target_unreachable',
      { cause: error },
    );
  }
  // The agent is away, too old or gone, which no call was made for.
  if (error instanceof HttpException)
    return new StreamRelayError('target_unreachable', { cause: error });
  return error;
};

/**
 * The screens and files of running workspaces: through the stream relay on
 * Rebroid's own host, and through the agent of any other. Every call fails as
 * those of the relay do.
 */
@Injectable()
export class WorkspaceScreens {
  constructor(
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
    private readonly hosts: WorkspaceHosts,
  ) {}

  /** Whether something is there that can show the workspaces of the host. */
  isInstalled(hostId: string) {
    return hostId !== localHostId || this.relay.installed;
  }

  /** Replaces all session tokens the workspace accepts. */
  setTokens(
    target: WorkspaceScreenTarget,
    tokens: WorkspaceTokens,
    signal?: AbortSignal,
  ): Promise<void> {
    if (isLocal(target))
      return this.relay.setWorkspaceTokens(target, tokens, signal);
    return this.behindAgent(target, signal, (client, during) =>
      client.setTokens(behindAgent, target.masterToken, tokens, during),
    );
  }

  /** The workspace's stream, open and paused. Listen to it, then call `resume()`. */
  openStream(
    target: WorkspaceScreenTarget,
    token: string,
    signal?: AbortSignal,
  ): Promise<WebSocket> {
    if (isLocal(target))
      return this.relay.openWorkspaceStream(target.address, token, signal);
    return this.behindAgent(target, signal, (client, during) =>
      client.openStream(behindAgent, token, during),
    );
  }

  /** Streams `body` to the percent-encoded `path`. Fails also with the error of `body`, and never destroys it. */
  upload(
    target: WorkspaceScreenTarget,
    token: string,
    path: string,
    body: Readable,
    signal?: AbortSignal,
  ): Promise<void> {
    if (isLocal(target))
      return this.relay.uploadToWorkspace(
        target.address,
        token,
        path,
        body,
        signal,
      );
    return this.behindAgent(target, signal, (client, during) =>
      client.upload(behindAgent, token, path, undefined, during, (request) =>
        sendBody(body, request),
      ),
    );
  }

  /** A PNG of the screen, which the workspace made: do not trust it. */
  screenshot(
    target: WorkspaceScreenTarget,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    if (isLocal(target))
      return this.relay.screenshotOfWorkspace(target, signal);
    return this.behindAgent(target, signal, async (client, during) =>
      screenshotIn(
        await client.screenshot(behindAgent, target.masterToken, during),
        { signal, withinMs: answerWithinMs },
      ),
    );
  }

  /** Does one input with the token for it. After `timeout`, `unavailable` and an aborted signal it may still have happened. */
  sendInput(
    target: WorkspaceScreenTarget,
    inputToken: string,
    input: WorkspaceInput,
    signal?: AbortSignal,
  ): Promise<void> {
    if (isLocal(target))
      return this.relay.sendInputToWorkspace(
        target.address,
        inputToken,
        input,
        signal,
      );
    return this.behindAgent(target, signal, (client, during) =>
      client.input(behindAgent, inputToken, input, during),
    );
  }

  /** An empty path is the folder that the workspace serves files from. */
  listFolder(
    target: WorkspaceScreenTarget,
    path: string,
    signal?: AbortSignal,
  ): Promise<WorkspaceFolderEntry[]> {
    if (isLocal(target))
      return this.relay.listWorkspaceFolder(target, path, signal);
    return this.behindAgent(target, signal, async (client, during) =>
      folderIn(
        await client.files(behindAgent, target.masterToken, path, during),
        { signal, withinMs: answerWithinMs },
      ),
    );
  }

  openFile(
    target: WorkspaceScreenTarget,
    path: string,
    signal?: AbortSignal,
  ): Promise<WorkspaceFileContent> {
    if (isLocal(target))
      return this.relay.openWorkspaceFile(target, path, signal);
    return this.behindAgent(target, signal, async (client, during) =>
      fileIn(await client.file(behindAgent, target.masterToken, path, during)),
    );
  }

  private async behindAgent<T>(
    { hostId, workspaceId }: WorkspaceScreenTarget,
    signal: AbortSignal = never,
    ask: (
      client: WorkspaceClient<WebSocket>,
      signal: AbortSignal,
    ) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const host = this.hosts.remote(hostId);
    const client = new WorkspaceClient(
      (_address, _port, during) => host.connect(workspaceId, during),
      (...of) => new WebSocket(...of),
    );
    try {
      return await ask(client, signal);
    } catch (error) {
      signal.throwIfAborted();
      throw relayErrorOf(error);
    }
  }
}

const isLocal = ({ hostId }: WorkspaceScreenTarget) => hostId === localHostId;
