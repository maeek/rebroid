import { writeSync } from "node:fs";
import { formatLogLine } from "@rebroid/core/logging/log-line";
import { Worker } from "node:worker_threads";

export type ProcessFaultSource = "uncaught exception" | "unhandled rejection";

type FaultLogLevel = "error" | "fatal";

export interface ProcessFaultGuardOptions {
  /** Faults tolerated inside the window before the process shuts down. */
  maxFaults?: number;
  windowMs?: number;
  now?: () => number;
  log?: (level: FaultLogLevel, message: string) => void;
  /** Starts a graceful shutdown. The guard exits once it settles or times out. */
  shutdown?: () => Promise<unknown>;
  shutdownTimeoutMs?: number;
  exit?: (code: number) => void;
}

/**
 * Keeps one failing session from taking down every other connection. A fault that escapes a
 * socket, timer or promise callback is logged and the process keeps serving. A burst of faults
 * means shared state is likely broken, so the process shuts down and the container restarts it.
 */
export class ProcessFaultGuard {
  private readonly maxFaults: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly log: (level: FaultLogLevel, message: string) => void;
  private readonly shutdownTimeoutMs: number;
  private readonly exit: (code: number) => void;
  private shutdown: (() => Promise<unknown>) | undefined;
  private faults: number[] = [];
  private stopping = false;

  constructor(options: ProcessFaultGuardOptions = {}) {
    this.maxFaults = options.maxFaults ?? 10;
    this.windowMs = options.windowMs ?? 60_000;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? writeStderr;
    this.shutdown = options.shutdown;
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? 10_000;
    this.exit = options.exit ?? ((code) => process.exit(code));
  }

  install(target: NodeJS.Process = process) {
    target.on("uncaughtException", (error) =>
      this.fault("uncaught exception", error),
    );
    target.on("unhandledRejection", (reason) =>
      this.fault("unhandled rejection", reason),
    );
    return this;
  }

  setShutdown(shutdown: () => Promise<unknown>) {
    this.shutdown = shutdown;
  }

  fault(source: ProcessFaultSource, error: unknown) {
    const now = this.now();
    this.faults = this.faults.filter((at) => now - at < this.windowMs);
    this.faults.push(now);
    this.log("error", `${source}: ${describe(error)}`);
    if (this.faults.length < this.maxFaults) return;
    this.fatal(
      `${this.faults.length} faults within ${this.windowMs}ms; shutting down`,
    );
  }

  fatal(reason: string, error?: unknown) {
    if (this.stopping) return;
    this.stopping = true;
    this.log(
      "fatal",
      `${reason}${error === undefined ? "" : `: ${describe(error)}`}`,
    );
    const shutdown = this.shutdown;
    if (!shutdown) {
      this.exit(1);
      return;
    }
    const timer = setTimeout(() => this.exit(1), this.shutdownTimeoutMs);
    timer.unref();
    void Promise.resolve()
      .then(shutdown)
      .catch((shutdownError: unknown) =>
        this.log("error", `shutdown failed: ${describe(shutdownError)}`),
      )
      .finally(() => {
        clearTimeout(timer);
        this.exit(1);
      });
  }
}

export interface EventLoopWatchdog {
  stop(): Promise<void>;
}

/**
 * A blocked event loop cannot notice that it is blocked, and Docker never restarts an unhealthy
 * container. A worker thread watches a heartbeat the main thread writes, and kills the process when
 * it stalls so the restart policy brings the sidecar back. The kernel drops signals a PID 1 sends to
 * itself, so the container needs an init process (Compose `init: true`).
 */
export function startEventLoopWatchdog(
  options: {
    stallMs?: number;
    heartbeatMs?: number;
    signal?: NodeJS.Signals;
  } = {},
): EventLoopWatchdog {
  const stallMs = options.stallMs ?? 30_000;
  const heartbeatMs = options.heartbeatMs ?? 1_000;
  const heartbeat = new BigInt64Array(new SharedArrayBuffer(8));
  const beat = () => Atomics.store(heartbeat, 0, BigInt(Date.now()));
  beat();
  const interval = setInterval(beat, heartbeatMs);
  interval.unref();
  const worker = new Worker(watchdogSource, {
    eval: true,
    workerData: {
      heartbeat,
      stallMs,
      checkMs: Math.min(heartbeatMs, stallMs),
      signal: options.signal ?? "SIGKILL",
    },
  });
  worker.unref();
  return {
    async stop() {
      clearInterval(interval);
      await worker.terminate();
    },
  };
}

// Runs in the worker. It writes straight to fd 2 because worker stdio is relayed by the blocked
// main thread.
const watchdogSource = `
const { workerData } = require("node:worker_threads");
const { writeSync } = require("node:fs");
const { heartbeat, stallMs, checkMs, signal } = workerData;
setInterval(() => {
  const stalledMs = Date.now() - Number(Atomics.load(heartbeat, 0));
  if (stalledMs < stallMs) return;
  try {
    writeSync(2, JSON.stringify({ level: 60, time: Date.now(), service: "display-sidecar", msg: "event loop stalled for " + stalledMs + "ms; killing the process so it restarts" }) + "\\n");
  } catch {
    // stderr is unavailable; restart the process anyway.
  }
  process.kill(process.pid, signal);
}, checkMs);
`;

function describe(error: unknown) {
  if (error instanceof Error) return error.stack ?? error.message;
  try {
    return String(error);
  } catch {
    return "unprintable error";
  }
}

/** Synchronous, so the line is written even when the process exits right after. */
function writeStderr(level: FaultLogLevel, message: string) {
  try {
    writeSync(2, `${formatLogLine(level, "display-sidecar", message)}\n`);
  } catch {
    // Nothing else can report it.
  }
}
