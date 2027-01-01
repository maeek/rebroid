import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import {
  actLineSchema,
  type ActDone,
  type ActRequest,
} from '@rebroid/core/automation/management/act-contract';
import { randomUUID } from 'node:crypto';
import { transportCode } from '../../common/transport-code';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import type { ActOptions, ManagementGateway } from './management-gateway';

/** Web sends a line every ten seconds while it works, so this much silence means that it is gone. */
const silenceLimitMs = 60_000;
const maxLineLength = 8 * 1024 * 1024;
const maxRefusalLength = 64 * 1024;

/** The request never reached web, so nothing can have happened. */
const unsentCodes = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

const unreachable =
  'The web service could not be reached for this step. Nothing was done.';
const lostAnswer =
  'The web service did not say how this step ended. It may have been done, so Rebroid does not repeat it.';
const lostReading = 'The web service did not answer this step.';

const refusalByStatus = (status: number) => {
  if (status === 401)
    return 'The web service rejected the orchestrator credentials.';
  if (status === 404) return 'The web service cannot do workflow steps.';
  return `The web service refused this step with status ${status}.`;
};

/** Follows the answer of web line by line. What is not clearly a refusal counts as perhaps done. */
@Injectable()
export class WebManagementGateway implements ManagementGateway {
  private readonly logger = new Logger(WebManagementGateway.name);

  constructor(private readonly config: ConfigService) {}

  async act(request: ActRequest, { reads, signal, onProgress }: ActOptions) {
    const requestId = randomUUID();
    const silence = new SilenceWatch(silenceLimitMs);
    const during = AbortSignal.any([signal, silence.signal]);
    /** Whatever broke, a step that only reads has simply failed. */
    const lost = (error: unknown) => {
      // A run that was stopped ended the request itself.
      if (!signal.aborted)
        this.logger.warn({
          requestId,
          uses: request.uses,
          silent: silence.signal.aborted,
          transportCode: transportCode(error),
        });
      return reads
        ? new TargetOperationError(lostReading, 'failed', { cause: error })
        : new TargetOperationError(lostAnswer, 'uncertain', { cause: error });
    };
    try {
      const response = await this.send(request, requestId, during).catch(
        (error: unknown) => {
          throw !during.aborted && unsentCodes.has(transportCode(error) ?? '')
            ? new TargetOperationError(unreachable, 'failed', { cause: error })
            : lost(error);
        },
      );
      silence.heard();
      if (response.status >= 400 && response.status < 500)
        throw new TargetOperationError(
          await refusalOf(response, during),
          'failed',
        );
      if (!response.ok || !response.body) {
        void response.body?.cancel().catch(() => undefined);
        throw lost(new Error(`Status ${response.status}`));
      }
      return await follow(response.body, onProgress, () => silence.heard());
    } catch (error) {
      throw error instanceof TargetOperationError ? error : lost(error);
    } finally {
      silence.end();
    }
  }

  private send(request: ActRequest, requestId: string, signal: AbortSignal) {
    return fetch(
      new URL(
        '/api/internal/automations/act',
        this.config.getOrThrow<string>('app.webInternalUrl'),
      ),
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          [orchestratorSecretHeader]:
            this.config.getOrThrow<string>('app.sharedSecret'),
          'x-request-id': requestId,
        },
        body: JSON.stringify(request),
        signal,
      },
    );
  }
}

/** Aborts when nothing was heard for a while. */
class SilenceWatch {
  private readonly controller = new AbortController();
  private timer: NodeJS.Timeout;

  constructor(private readonly limitMs: number) {
    this.timer = this.wait();
  }

  get signal() {
    return this.controller.signal;
  }

  heard() {
    clearTimeout(this.timer);
    this.timer = this.wait();
  }

  end() {
    clearTimeout(this.timer);
  }

  private wait() {
    return setTimeout(
      () => this.controller.abort(new Error('No answer.')),
      this.limitMs,
    );
  }
}

/** Reads lines until the one that says how the step ended. Throws when there is none. */
const follow = async (
  body: ReadableStream<Uint8Array>,
  onProgress: ActOptions['onProgress'],
  onData: () => void,
): Promise<ActDone> => {
  for await (const text of linesOf(body, onData)) {
    const line = actLineSchema.parse(JSON.parse(text));
    if (line.state === 'done') return line;
    if (line.state === 'failed')
      throw new TargetOperationError(
        line.message,
        line.certain ? 'failed' : 'uncertain',
        line.outputs && { data: line.outputs },
      );
    const { state: _, ...progress } = line;
    onProgress(progress);
  }
  throw new Error('The answer ended without a result.');
};

async function* linesOf(body: ReadableStream<Uint8Array>, onData: () => void) {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of body) {
    onData();
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    if (rest.length > maxLineLength) throw new Error('A line is too long.');
    for (const line of lines) if (line.trim()) yield line;
  }
  rest += decoder.decode();
  if (rest.trim()) yield rest;
}

/** Web says why it refused in the same form as in an answer that began. */
const refusalOf = async (response: Response, signal: AbortSignal) => {
  const byStatus = refusalByStatus(response.status);
  try {
    const text = await response.text();
    if (signal.aborted || text.length > maxRefusalLength) return byStatus;
    const line = actLineSchema.safeParse(JSON.parse(text));
    return line.success && line.data.state === 'failed'
      ? line.data.message
      : byStatus;
  } catch {
    return byStatus;
  }
};
