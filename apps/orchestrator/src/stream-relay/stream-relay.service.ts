import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { Duplex, Readable } from 'node:stream';
import { streamRelaySecretHeader } from '@rebroid/core/access/headers';
import {
  remoteDesktopProblems,
  type RemoteDesktopProtocol,
} from '@rebroid/core/contracts/remote-desktop-values';
import type { WorkspaceInput } from '@rebroid/core/contracts/workspace-input';
import { WebSocket } from 'ws';
import { z } from 'zod';
import {
  parseJsonBody,
  readBoundedStream,
} from '../common/bounded-json-response';
import { ResponseBodyLimitError } from '../common/bounded-response-body';
import {
  REMOTE_DESKTOP_SETTINGS,
  type RemoteDesktopSettingsStorage,
} from '../settings/contracts/settings-ports';
import {
  StreamRelayError,
  type StreamRelayHealth,
  type StreamRelayPort,
  type WorkspaceFileContent,
  type WorkspaceFolderEntry,
  type WorkspaceStreamTarget,
  type WorkspaceTokens,
} from './contracts/stream-relay.port';
import { askRelay, relayAnswerOf, type RelayAnswer } from './relay-request';
import { waitForRelay } from './wait-for-relay';

const HEALTH_TIMEOUT_MS = 2_000;
/** Longer than the relay itself waits for a target: 3 s to look a name up and 12 s to connect, or 5 s and 10 s for an answer. */
const ANSWER_TIMEOUT_MS = 20_000;
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
const MAX_SCREENSHOT_BYTES = 32 * 1024 * 1024;
const MAX_LISTING_BYTES = 16 * 1024 * 1024;

const targetAddressHeader = 'x-target-address';
const sessionTokenHeader = 'x-session-token';
const uploadPathHeader = 'x-upload-path';

const refusalSchema = z.object({
  code: z.enum([
    'target_refused',
    'target_unreachable',
    'timeout',
    'busy',
    'upstream_refused',
    'not_found',
  ]),
  problem: z.enum(remoteDesktopProblems).optional().catch(undefined),
});

const listingSchema = z.object({
  entries: z.array(
    z.object({
      name: z.string(),
      is_dir: z.boolean(),
      size: z.number().nullable(),
      mtime: z.string(),
    }),
  ),
});

interface RelayCall {
  method: string;
  path: string;
  headers?: OutgoingHttpHeaders;
  body?: string | Readable;
  answerWithinMs?: number;
  signal?: AbortSignal;
  keepsBody?: boolean;
}

/** The orchestrator's end of the stream relay's Unix socket. */
@Injectable()
export class StreamRelayService implements StreamRelayPort {
  private readonly logger = new Logger(StreamRelayService.name);
  private readonly socketPath: string;

  constructor(
    private readonly config: ConfigService,
    @Inject(REMOTE_DESKTOP_SETTINGS)
    private readonly settings: Pick<
      RemoteDesktopSettingsStorage,
      'readRemoteDesktopSettings'
    >,
  ) {
    this.socketPath = config.getOrThrow<string>('app.streamRelay.socketPath');
  }

  get installed() {
    return this.socketPath !== '';
  }

  async health(signal?: AbortSignal): Promise<StreamRelayHealth> {
    if (!this.installed) return 'not-installed';
    try {
      await this.call({
        method: 'GET',
        path: '/v1/health',
        answerWithinMs: HEALTH_TIMEOUT_MS,
        signal,
      });
      return 'ok';
    } catch {
      signal?.throwIfAborted();
      return 'unavailable';
    }
  }

  openRdp(address: string, signal?: AbortSignal): Promise<Duplex> {
    return this.openTcp('/v1/guests/rdp', { address }, signal);
  }

  async openRemote(
    host: string,
    port: number,
    signal?: AbortSignal,
    protocol?: RemoteDesktopProtocol,
  ): Promise<Duplex> {
    const { serverSshPort } =
      protocol === 'ssh'
        ? await this.settings.readRemoteDesktopSettings()
        : { serverSshPort: null };
    signal?.throwIfAborted();
    const target = {
      host,
      port: `${port}`,
      ...(serverSshPort !== null && { serverPort: `${serverSshPort}` }),
    };
    return this.openTcp('/v1/remote/tcp', target, signal);
  }

  async setWorkspaceTokens(
    { address, masterToken }: WorkspaceStreamTarget,
    tokens: WorkspaceTokens,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.call({
      method: 'PUT',
      path: '/v1/workspaces/tokens',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, masterToken, tokens }),
      signal,
    });
  }

  async openWorkspaceStream(
    address: string,
    token: string,
    signal?: AbortSignal,
  ): Promise<WebSocket> {
    this.assertInstalled();
    return waitForRelay(signal, ({ resolve, fail, answerWithin }) => {
      const stream = new WebSocket(
        `ws+unix:${this.socketPath}:/v1/workspaces/stream`,
        {
          followRedirects: false,
          headers: this.authorized({
            [targetAddressHeader]: address,
            [sessionTokenHeader]: token,
          }),
          maxPayload: MAX_MESSAGE_BYTES,
          perMessageDeflate: false,
        },
      );
      const unavailable = (cause: unknown) =>
        fail(new StreamRelayError('unavailable', { cause }));
      // Stays once the stream is open: `close` follows every error.
      stream.on('error', unavailable);
      stream.once('unexpected-response', (_request, response) => {
        relayAnswerOf(response)
          .then((answer) => fail(this.refusalOf(answer)))
          .catch(unavailable);
      });
      stream.once('open', () => {
        stream.pause();
        resolve(stream);
      });
      answerWithin(ANSWER_TIMEOUT_MS);
      return () => stream.terminate();
    });
  }

  async uploadToWorkspace(
    address: string,
    token: string,
    path: string,
    body: Readable,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.call({
      method: 'POST',
      path: '/v1/workspaces/upload',
      headers: {
        [targetAddressHeader]: address,
        [sessionTokenHeader]: token,
        [uploadPathHeader]: path,
      },
      body,
      signal,
    });
  }

  async screenshotOfWorkspace(
    target: WorkspaceStreamTarget,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const body = await this.read('screenshot', target, signal);
    return this.whole(body, MAX_SCREENSHOT_BYTES, signal);
  }

  async sendInputToWorkspace(
    address: string,
    inputToken: string,
    input: WorkspaceInput,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.call({
      method: 'POST',
      path: '/v1/workspaces/input',
      headers: {
        [targetAddressHeader]: address,
        [sessionTokenHeader]: inputToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify(input),
      signal,
    });
  }

  async listWorkspaceFolder(
    target: WorkspaceStreamTarget,
    path: string,
    signal?: AbortSignal,
  ): Promise<WorkspaceFolderEntry[]> {
    const query = new URLSearchParams({ path });
    const body = await this.read(`files?${query}`, target, signal);
    const text = await this.whole(body, MAX_LISTING_BYTES, signal);
    try {
      return parseJsonBody(text.toString(), listingSchema).entries.map(
        ({ name, is_dir, size, mtime }) => ({
          name,
          isFolder: is_dir,
          bytes: is_dir ? null : size,
          modified: mtime,
        }),
      );
    } catch (cause) {
      throw new StreamRelayError('upstream_refused', { cause });
    }
  }

  async openWorkspaceFile(
    target: WorkspaceStreamTarget,
    path: string,
    signal?: AbortSignal,
  ): Promise<WorkspaceFileContent> {
    const query = new URLSearchParams({ path });
    const body = await this.read(`file?${query}`, target, signal);
    const bytes = Number(body.headers['content-length'] ?? NaN);
    return { bytes: Number.isSafeInteger(bytes) ? bytes : null, body };
  }

  private async read(
    what: string,
    { address, masterToken }: WorkspaceStreamTarget,
    signal?: AbortSignal,
  ): Promise<IncomingMessage> {
    const { body } = await this.call({
      method: 'GET',
      path: `/v1/workspaces/${what}`,
      headers: {
        [targetAddressHeader]: address,
        [sessionTokenHeader]: masterToken,
      },
      signal,
      keepsBody: true,
    });
    if (!body) throw new StreamRelayError('unavailable');
    return body;
  }

  /** Reads an answer to its end within the time the relay had to begin it. */
  private async whole(
    body: IncomingMessage,
    maxBytes: number,
    signal?: AbortSignal,
  ) {
    const late = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
    const close = () => body.destroy();
    const ends = signal ? AbortSignal.any([signal, late]) : late;
    ends.addEventListener('abort', close, { once: true });
    if (ends.aborted) close();
    try {
      return await readBoundedStream(body, maxBytes);
    } catch (cause) {
      signal?.throwIfAborted();
      throw new StreamRelayError(
        cause instanceof ResponseBodyLimitError
          ? 'upstream_refused'
          : 'unavailable',
        { cause },
      );
    } finally {
      ends.removeEventListener('abort', close);
    }
  }

  private async openTcp(
    path: string,
    target: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    const { socket } = await this.call({
      method: 'GET',
      path: `${path}?${new URLSearchParams(target)}`,
      headers: { connection: 'Upgrade', upgrade: 'rebroid-tcp' },
      signal,
    });
    if (!socket) throw new StreamRelayError('unavailable');
    return socket;
  }

  private async call({
    headers,
    answerWithinMs = ANSWER_TIMEOUT_MS,
    ...request
  }: RelayCall): Promise<RelayAnswer> {
    this.assertInstalled();
    const answer = await askRelay({
      ...request,
      socketPath: this.socketPath,
      headers: this.authorized(headers),
      answerWithinMs,
    });
    if (answer.socket || (answer.status >= 200 && answer.status < 300))
      return answer;
    throw this.refusalOf(answer);
  }

  private assertInstalled() {
    if (!this.installed) throw new StreamRelayError('not_installed');
  }

  private authorized(headers: OutgoingHttpHeaders = {}) {
    return {
      ...headers,
      [streamRelaySecretHeader]: this.config.getOrThrow<string>(
        'app.streamRelay.sharedSecret',
      ),
    };
  }

  private refusalOf({ status, text }: RelayAnswer) {
    try {
      const { code, problem } = parseJsonBody(text, refusalSchema);
      return new StreamRelayError(code, { problem });
    } catch {
      // Without a code, the relay did not get as far as the target.
      this.logger.warn(`The stream relay answered a request with ${status}.`);
      // It read the request and found its content invalid or too large.
      const refusedContent = status === 400 || status === 413;
      return new StreamRelayError(
        refusedContent ? 'upstream_refused' : 'unavailable',
      );
    }
  }
}
