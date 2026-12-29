import type { WebSocket } from '@fastify/websocket';
import {
  type ConsoleCloseReason,
  reasonOfSignal,
} from '../../console-sessions/console-close-reasons';
import { ConsoleQueueLimit } from '../../console-sessions/console-queue-limit';
import type { StreamGate } from './workspace-screen-holds';
import type { StreamDirection } from './workspace-stream-metrics';

/** Exported for the specs. */
export const streamPipeLimits = {
  /** A pause in which the browser takes nothing for this long ends the stream. */
  slowBrowserMs: 30_000,
  /** What may wait for the workspace before the browser is paused. */
  workspaceQueueBytes: 1024 * 1024,
  /** A workspace that takes nothing for this long ends the stream. Shorter than the monitor takes to miss a paused browser. */
  slowWorkspaceMs: 15_000,
} as const;

type Message = Buffer | ArrayBuffer | Buffer[];

const sizeOf = (message: Message) =>
  Array.isArray(message)
    ? message.reduce((total, part) => total + part.length, 0)
    : message.byteLength;

interface StreamPipeOptions {
  /** The browser's connection. The monitor aborts `signal` when it closes. */
  browser: WebSocket;
  /** The workspace's stream, as the relay hands it out: open and paused. */
  workspace: WebSocket;
  signal: AbortSignal;
  /** What of the browser's text the workspace gets while a workflow uses its screen. */
  gate: StreamGate;
  onInput: () => void;
  onBytes: (direction: StreamDirection, bytes: number) => void;
  /** The browser took bytes that were waiting. */
  onDrained: () => void;
  /** How long the workspace waited for the browser. */
  onPaused: (durationMs: number) => void;
}

/**
 * Copies whole messages both ways until one side ends, text as text and binary
 * as binary. Only the gate reads them, on their way to the workspace. Each side
 * is paused while the other is slow. Resolves with why it ended and never rejects. It ends the workspace's
 * stream and leaves the browser's connection to the caller.
 */
export const runStreamPipe = ({
  browser,
  workspace,
  signal,
  gate,
  onInput,
  onBytes,
  onDrained,
  onPaused,
}: StreamPipeOptions): Promise<ConsoleCloseReason> =>
  new Promise((resolve) => {
    let finished = false;
    const finish = (reason: ConsoleCloseReason) => {
      if (finished) return;
      finished = true;
      clearTimeout(slowWorkspace);
      endPause();
      stopGate();
      signal.removeEventListener('abort', onAbort);
      browser.off('message', fromBrowser);
      workspace.terminate();
      resolve(reason);
    };
    const onAbort = () => finish(reasonOfSignal(signal));

    // ---- to the browser ----

    const queue = new ConsoleQueueLimit();
    /** Bytes handed to the browser's connection and not taken yet. */
    let toBrowser = 0;
    let pausedAt = 0;
    let slowBrowser: NodeJS.Timeout | undefined;
    const endPause = () => {
      if (!slowBrowser) return;
      clearTimeout(slowBrowser);
      slowBrowser = undefined;
      onPaused(performance.now() - pausedAt);
    };
    const takenByBrowser = (bytes: number, error?: Error) => {
      if (finished) return;
      if (error) return finish('closed');
      toBrowser -= bytes;
      queue.drained(bytes, performance.now());
      onDrained();
      if (!slowBrowser) return;
      if (toBrowser > queue.bytes / 2) {
        slowBrowser.refresh();
        return;
      }
      endPause();
      workspace.resume();
    };
    workspace.on('message', (message: Message, isBinary: boolean) => {
      if (finished) return;
      const bytes = sizeOf(message);
      onBytes('to_browser', bytes);
      if (toBrowser === 0) queue.started(performance.now());
      toBrowser += bytes;
      browser.send(message, { binary: isBinary }, (error) =>
        takenByBrowser(bytes, error),
      );
      if (slowBrowser || toBrowser <= queue.bytes) return;
      workspace.pause();
      pausedAt = performance.now();
      slowBrowser = setTimeout(
        () => finish('slow_client'),
        streamPipeLimits.slowBrowserMs,
      );
    });

    // ---- to the workspace ----

    let toWorkspace = 0;
    let slowWorkspace: NodeJS.Timeout | undefined;
    const takenByWorkspace = (bytes: number, error?: Error) => {
      if (finished) return;
      if (error) return finish('upstream_failed');
      toWorkspace -= bytes;
      if (!slowWorkspace || toWorkspace > 0) return;
      clearTimeout(slowWorkspace);
      slowWorkspace = undefined;
      // Its answers to pings waited too.
      onDrained();
      browser.resume();
    };
    const fromBrowser = (message: Message, isBinary: boolean) => {
      onInput();
      onBytes('to_workspace', sizeOf(message));
      const passed =
        isBinary || !Buffer.isBuffer(message) ? message : gate.pass(message);
      if (passed !== null) toTheWorkspace(passed, isBinary);
    };
    const toTheWorkspace = (message: Message | string, isBinary: boolean) => {
      if (finished) return;
      const bytes =
        typeof message === 'string'
          ? Buffer.byteLength(message)
          : sizeOf(message);
      toWorkspace += bytes;
      workspace.send(message, { binary: isBinary }, (error) =>
        takenByWorkspace(bytes, error),
      );
      if (slowWorkspace || toWorkspace <= streamPipeLimits.workspaceQueueBytes)
        return;
      browser.pause();
      slowWorkspace = setTimeout(
        () => finish('upstream_failed'),
        streamPipeLimits.slowWorkspaceMs,
      );
    };
    browser.on('message', fromBrowser);
    const stopGate = gate.onFreed((message) => toTheWorkspace(message, false));

    // ---- how it ends ----

    workspace.once('close', () => finish('upstream_failed'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) return onAbort();
    // It can have ended before anything listened, and then it does not say so again.
    if (workspace.readyState !== 1) return finish('upstream_failed');
    browser.resume();
    workspace.resume();
  });
