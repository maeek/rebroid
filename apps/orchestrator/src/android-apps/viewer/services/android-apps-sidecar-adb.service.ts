import type { ScreenOrientation } from '@rebroid/core/android/screen-orientation';
import { randomUUID } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DisplaySidecarApiSchemas } from '@rebroid/display-sidecar-contracts';
import { z } from 'zod';
import { ResponseBodyLimitError } from '../../../common/bounded-response-body';
import {
  parseJsonBody,
  readBoundedResponseText,
} from '../../../common/bounded-json-response';
import {
  displaySidecarJsonHeaders,
  displaySidecarUrl,
} from '../../../common/display-sidecar-request';
import { getErrorMessage } from '../../../common/error-message';
import { waitForOperation } from '../../../common/wait-for-operation';
import { TargetOperationError } from '../../../workflow-targets/contracts/machine-ports';
import { AndroidApplication } from '../../android-application.entity';
import type {
  AndroidAutomationUiTextInput,
  AndroidAutomationUiTextResult,
} from '../../contracts/android-apps-automation.port';
import {
  AndroidAppsViewerNetworkService,
  type PreparedViewerTarget,
} from './android-apps-viewer-network.service';

/** Reading and setting the size of the display takes a few ADB commands. */
const DISPLAY_SIZE_TIMEOUT_MS = 15_000;

const displaySizeHoldSchema = z.object({
  held: z.boolean(),
}) satisfies z.ZodType<DisplaySidecarApiSchemas['DisplaySizeHoldDto']>;

const uiTextResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('found'),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
  }),
  z.object({
    status: z.enum([
      'not_found',
      'hierarchy_unavailable',
      'tap_outcome_unknown',
    ]),
  }),
]);

/** Covers acknowledgements, listings and text up to the sidecar's 2 MiB default. */
const ADB_DEFAULT_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
/** UI dumps and shell output carry escaped text plus diagnostics. */
const ADB_TEXT_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
/** Base64 screenshots and pulled files, sized to the sidecar's 64 MiB binary default. */
const ADB_BINARY_MAX_RESPONSE_BYTES = 96 * 1024 * 1024;

const clipboardResponseSchema = z.object({
  text: z.string(),
  supported: z.boolean(),
});
const screenshotResponseSchema = z.object({
  mimeType: z.string(),
  dataUrl: z.string(),
  capturedAt: z.string(),
});
const shellResponseSchema = z.object({
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number(),
});

const pulledFileResponseSchema = z.object({
  path: z.string(),
  contentBase64: z.string(),
  sizeBytes: z.number(),
});
const fileListResponseSchema = z.object({ files: z.array(z.string()) });
const uiDumpAttemptSchema = z.object({
  command: z.string(),
  compressed: z.boolean(),
  durationMs: z.number(),
  exitCode: z.number().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  xmlBytes: z.number(),
  rawNodeCount: z.number(),
});
const uiDumpResponseSchema = z.object({
  status: z.enum(['available', 'failed']),
  xml: z.string().optional(),
  error: z.string().optional(),
  dumpedAt: z.string(),
  diagnostics: uiDumpAttemptSchema.optional(),
  attempts: z.array(uiDumpAttemptSchema).optional(),
}) satisfies z.ZodType<DisplaySidecarApiSchemas['AdbUiDumpDto']>;

/** Failures after which the device may still have done what it was asked. */
const lostAnswerStatuses = new Set([502, 503, 504]);
const lostAnswerCodes = new Set<unknown>(['adb_timed_out', 'adb_interrupted']);

/** An answer for HTTP callers that also tells a workflow how the work ended. */
const adbFailure = (
  message: string,
  { mayHaveRun, timedOut }: { mayHaveRun: boolean; timedOut?: boolean },
) =>
  new ConflictException(message, {
    cause: new TargetOperationError(
      message,
      mayHaveRun ? 'uncertain' : 'failed',
      { timedOut },
    ),
  });

interface AdbRequestOptions extends RequestInit {
  requestTimeoutMs?: number;
  awaitMutation?: boolean;
  maxResponseBytes?: number;
}

@Injectable()
export class AndroidAppsSidecarAdbService {
  constructor(
    private readonly config: ConfigService,
    private readonly viewerNetwork: AndroidAppsViewerNetworkService,
  ) {}

  async getClipboard(app: AndroidApplication, signal?: AbortSignal) {
    return this.request(app, '/clipboard', { signal }).then((result) =>
      this.validate(result, clipboardResponseSchema),
    );
  }

  async setClipboard(
    app: AndroidApplication,
    text: string,
    signal?: AbortSignal,
  ) {
    return this.request(app, '/clipboard', {
      signal,
      method: 'PUT',
      body: JSON.stringify({ text }),
      awaitMutation: true,
    }).then((result) => this.validate(result, clipboardResponseSchema));
  }

  async tap(
    app: AndroidApplication,
    x: number,
    y: number,
    signal?: AbortSignal,
  ) {
    return this.executeInput(app, '/tap', { x, y }, signal);
  }

  async swipe(
    app: AndroidApplication,
    input: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      durationMs: number;
    },
    signal?: AbortSignal,
  ) {
    return this.executeInput(app, '/swipe', input, signal);
  }

  async inputText(app: AndroidApplication, text: string, signal?: AbortSignal) {
    return this.executeInput(app, '/input-text', { text }, signal);
  }

  async key(app: AndroidApplication, key: string, signal?: AbortSignal) {
    return this.executeInput(app, '/key', { key }, signal);
  }

  async rotateDisplay(
    app: AndroidApplication,
    orientation: ScreenOrientation,
    signal?: AbortSignal,
  ) {
    return this.executeInput(app, '/rotate-display', { orientation }, signal);
  }

  /** Returns the device to its configured size and keeps it there. */
  async holdDisplaySize(app: AndroidApplication, holdId: string) {
    await this.changeDisplaySizeHold(app, holdId, 'PUT');
  }

  async releaseDisplaySize(app: AndroidApplication, holdId: string) {
    await this.changeDisplaySizeHold(app, holdId, 'DELETE');
  }

  private async changeDisplaySizeHold(
    app: AndroidApplication,
    holdId: string,
    method: 'PUT' | 'DELETE',
  ) {
    const result = await this.request(
      app,
      `/display-size-holds/${encodeURIComponent(holdId)}`,
      {
        method,
        requestTimeoutMs: DISPLAY_SIZE_TIMEOUT_MS,
        awaitMutation: true,
      },
    );
    this.validate(result, displaySizeHoldSchema);
  }

  async shell(
    app: AndroidApplication,
    command: string,
    timeoutMs: number,
    signal?: AbortSignal,
    deadline?: number,
  ) {
    signal?.throwIfAborted();
    const target = await this.viewerNetwork.requireViewerTarget(app, signal);
    signal?.throwIfAborted();
    const budget =
      deadline === undefined
        ? timeoutMs
        : Math.min(timeoutMs, Math.floor(deadline - Date.now()));
    if (budget <= 0) {
      throw new DOMException('ADB command deadline reached.', 'TimeoutError');
    }
    return this.requestPrepared(target, '/shell', {
      signal,
      method: 'POST',
      body: JSON.stringify({ command, timeoutMs: budget }),
      requestTimeoutMs:
        deadline === undefined
          ? Math.max(20_000, budget + 2_000)
          : budget + 2_000,
      awaitMutation: true,
      maxResponseBytes: ADB_TEXT_MAX_RESPONSE_BYTES,
    }).then((result) => this.validate(result, shellResponseSchema));
  }

  async dumpUi(app: AndroidApplication, signal?: AbortSignal) {
    return this.request(app, '/ui-dump', {
      signal,
      maxResponseBytes: ADB_TEXT_MAX_RESPONSE_BYTES,
    }).then((result) => this.validate(result, uiDumpResponseSchema));
  }

  async uiText(
    app: AndroidApplication,
    input: AndroidAutomationUiTextInput,
    runSignal?: AbortSignal,
  ): Promise<AndroidAutomationUiTextResult> {
    const deadline = performance.now() + input.timeoutMs;
    const timeout = AbortSignal.timeout(input.timeoutMs);
    const signal = runSignal ? AbortSignal.any([runSignal, timeout]) : timeout;
    const timedOut = () =>
      new DOMException('UI text request timed out.', 'TimeoutError');
    signal.throwIfAborted();
    const target = await this.viewerNetwork.requireViewerTarget(app, signal);
    signal.throwIfAborted();
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) throw timedOut();

    const operationId = input.operation === 'tap' ? randomUUID() : undefined;
    const payload = {
      ...input,
      timeoutMs: remaining,
      operationId,
    } satisfies DisplaySidecarApiSchemas['AdbUiTextDto'];
    const request = this.requestPrepared(target, '/ui-text', {
      signal,
      method: 'POST',
      redirect: 'error',
      requestTimeoutMs: remaining + (operationId ? 2_000 : 0),
      awaitMutation: operationId !== undefined,
      body: JSON.stringify(payload),
    });
    // Cancel the sidecar poll without dropping the response that confirms it settled.
    const cancel = operationId
      ? addAbortListener(signal, () => {
          void this.requestPrepared(target, `/ui-text/${operationId}`, {
            method: 'DELETE',
            redirect: 'error',
            requestTimeoutMs: 2_000,
          }).catch(() => undefined);
        })
      : undefined;
    try {
      const response = await (operationId
        ? request
        : waitForOperation(request, signal));
      if (operationId) {
        runSignal?.throwIfAborted();
      } else {
        signal.throwIfAborted();
        if (performance.now() >= deadline) throw timedOut();
      }
      const parsed = uiTextResponseSchema.safeParse(response);
      if (!parsed.success) {
        throw new ConflictException(
          'Display sidecar returned a malformed UI text response.',
        );
      }
      return parsed.data;
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    } finally {
      cancel?.[Symbol.dispose]();
    }
  }

  async pushFile(
    app: AndroidApplication,
    path: string,
    contentBase64: string,
    signal?: AbortSignal,
  ) {
    return this.request<{ pushed: boolean }>(app, '/files', {
      method: 'PUT',
      body: JSON.stringify({ path, contentBase64 }),
      requestTimeoutMs: 35_000,
      awaitMutation: true,
      signal,
    });
  }

  async pullFile(app: AndroidApplication, path: string, signal?: AbortSignal) {
    return this.request(app, `/files?path=${encodeURIComponent(path)}`, {
      signal,
      maxResponseBytes: ADB_BINARY_MAX_RESPONSE_BYTES,
    }).then((result) => this.validate(result, pulledFileResponseSchema));
  }

  async deleteFile(
    app: AndroidApplication,
    path: string,
    signal?: AbortSignal,
  ) {
    return this.request<{ deleted: boolean }>(app, '/files', {
      method: 'DELETE',
      body: JSON.stringify({ path }),
      awaitMutation: true,
      signal,
    });
  }

  async fileExists(
    app: AndroidApplication,
    path: string,
    signal?: AbortSignal,
  ) {
    const result = await this.request<{ exists?: unknown } | null>(
      app,
      `/files/exists?path=${encodeURIComponent(path)}`,
      { signal },
    );
    if (typeof result?.exists !== 'boolean') {
      throw new ConflictException(
        'Display sidecar returned a malformed file existence response.',
      );
    }
    return result.exists;
  }

  async listFiles(app: AndroidApplication, path: string, signal?: AbortSignal) {
    const result = await this.request(
      app,
      `/files/list?path=${encodeURIComponent(path)}`,
      { signal },
    );
    return this.validate(result, fileListResponseSchema).files;
  }

  async logcat(app: AndroidApplication, tail: number) {
    return this.request<{ source: 'adb'; collectedAt: string; output: string }>(
      app,
      `/logcat?tail=${tail}`,
      { signal: AbortSignal.timeout(8_000), maxResponseBytes: 512 * 1024 },
      'transport',
    ).catch((error: unknown) => {
      if (!(error instanceof ResponseBodyLimitError)) throw error;
      return {
        source: 'adb' as const,
        collectedAt: new Date().toISOString(),
        output: 'The ADB log tail exceeds the byte limit. Request fewer lines.',
      };
    });
  }

  async screenshot(app: AndroidApplication, signal?: AbortSignal) {
    return this.request(app, '/screenshot', {
      signal,
      maxResponseBytes: ADB_BINARY_MAX_RESPONSE_BYTES,
    }).then((result) => this.validate(result, screenshotResponseSchema));
  }

  async captureSnapshotPng(
    app: AndroidApplication & { containerStartedAt: string },
    adbHost: string,
    signal: AbortSignal,
    maxResponseBytes: number,
  ) {
    const target = await this.viewerNetwork.requireObservedAdbTransport(
      app,
      adbHost,
      signal,
    );
    return this.requestPrepared(target, '/screenshot', {
      signal,
      maxResponseBytes,
      redirect: 'error',
    });
  }

  private async executeInput(
    app: AndroidApplication,
    path: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ) {
    const result = await this.request<{ executed?: unknown } | null>(
      app,
      path,
      {
        signal,
        method: 'POST',
        body: JSON.stringify(input),
        awaitMutation: true,
      },
    );
    if (result?.executed !== true) {
      throw adbFailure(
        'Display sidecar did not confirm the ADB input command.',
        { mayHaveRun: true },
      );
    }
    return { executed: true };
  }

  private async request<T = unknown>(
    app: AndroidApplication,
    path: string,
    options: AdbRequestOptions = {},
    purpose?: 'transport',
  ): Promise<T> {
    options.signal?.throwIfAborted();
    const target = await this.viewerNetwork.requireViewerTarget(
      app,
      options.signal ?? undefined,
      purpose,
    );
    return this.requestPrepared<T>(target, path, options);
  }

  private async requestPrepared<T = unknown>(
    target: PreparedViewerTarget,
    path: string,
    {
      requestTimeoutMs = 20_000,
      awaitMutation = false,
      maxResponseBytes = ADB_DEFAULT_MAX_RESPONSE_BYTES,
      ...init
    }: AdbRequestOptions,
  ): Promise<T> {
    init.signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(requestTimeoutMs);
    const url = displaySidecarUrl(
      this.config,
      `/rebroid/adb/${encodeURIComponent(target.udid)}${path}`,
    );
    const headers = displaySidecarJsonHeaders(this.config, init);
    const transportFailure = (error: unknown): never => {
      if (error instanceof ResponseBodyLimitError) throw error;
      if (!init.signal?.aborted || awaitMutation)
        this.viewerNetwork.invalidateViewerTarget(target);
      throw adbFailure(
        `Display sidecar ADB API is not reachable: ${getErrorMessage(error)}`,
        { mayHaveRun: awaitMutation },
      );
    };
    const response = await fetch(url, {
      ...init,
      headers,
      // Once sent, a mutation holds its admission until acknowledgement or transport failure.
      signal:
        init.signal && !awaitMutation
          ? AbortSignal.any([init.signal, timeout])
          : timeout,
    }).catch(transportFailure);

    const text = await readBoundedResponseText(
      response,
      maxResponseBytes,
    ).catch(transportFailure);
    let payload: unknown;
    let parsed = true;
    try {
      payload = parseJsonBody(text) ?? null;
    } catch {
      parsed = false;
    }
    if (!response.ok) {
      if (response.status >= 500)
        this.viewerNetwork.invalidateViewerTarget(target);
      const { message, code } =
        typeof payload === 'object' && payload !== null
          ? (payload as { message?: unknown; code?: unknown })
          : {};
      throw adbFailure(
        typeof message === 'string' && message
          ? message
          : `Display sidecar ADB API returned ${response.status}.`,
        {
          mayHaveRun:
            awaitMutation &&
            (lostAnswerCodes.has(code) ||
              lostAnswerStatuses.has(response.status)),
          timedOut: code === 'adb_timed_out',
        },
      );
    }
    if (!parsed) {
      throw adbFailure('Display sidecar ADB API returned invalid JSON.', {
        mayHaveRun: awaitMutation,
      });
    }

    return payload as T;
  }

  private validate<T>(value: unknown, schema: z.ZodType<T>): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      throw new ConflictException(
        'Display sidecar returned a malformed ADB response.',
      );
    }
    return parsed.data;
  }
}
