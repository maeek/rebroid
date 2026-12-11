import type { Logger } from "@nestjs/common";
import type { AdbChildProcess, AdbService } from "../adb/adb.service";
import type { SidecarConfigService } from "../shared/sidecar-config.service";
import type { DirectAdbConnection } from "./direct-adb-connection";
import type { ScrcpyCompatibilityProbe } from "./scrcpy-compatibility";
import type { ScrcpyControlQueue } from "./scrcpy-control-queue";
import type { ScrcpyLivePointers } from "./scrcpy-live-pointers";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import type { ReverseSocketAcceptor } from "./scrcpy-reverse-socket-acceptor";
import type { ScrcpySourceStream } from "./scrcpy-source-stream";
import type { ScrcpyStreamSessionRegistry } from "./scrcpy-stream-session-registry";
import type { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import type {
  ForwardedVideoSocket,
  ScrcpyAttemptResult,
  ScrcpyMediaSink,
  ScrcpySocket,
  ScrcpyStreamOptions,
  ScrcpyTunnelMode,
} from "./scrcpy.types";

export const SCRCPY_LOCALHOST = "127.0.0.1";
export const SCRCPY_SOCKET_CONNECT_TIMEOUT_MS = 10_000;

export interface ActiveControlSocket {
  socket: ScrcpySocket;
  udid: string;
  stopAttempt: (reason?: string) => Promise<void>;
  captureReady: boolean;
  resetDispatchPending: boolean;
  pointers?: ScrcpyLivePointers;
}

export interface ScrcpyServerLaunch {
  process: AdbChildProcess;
  detached: boolean;
}

export interface ActiveScrcpySource {
  profileKey: string;
  stream: ScrcpySourceStream;
  compatibility: Promise<ScrcpyCompatibilityProbe | null>;
  idleTimer: NodeJS.Timeout | null;
  resetTimer: NodeJS.Timeout | null;
  resetWatchdog: ScrcpyVideoResetWatchdog;
  resetPending: boolean;
  resetReason: string;
  resetGeneration: number;
  resetCount: number;
  lastResetAt: number;
  resetStartedAt: number;
}

/**
 * The ScrcpyService state and operations that a source run and its capture
 * attempts use. The service binds each operation late, so the attempt always
 * calls the service's current implementation.
 */
export interface ScrcpyAttemptHost {
  readonly adb: AdbService;
  readonly config: SidecarConfigService;
  readonly logger: Logger;
  readonly sources: ReadonlyMap<string, ActiveScrcpySource>;
  readonly controlSockets: Map<string, ActiveControlSocket>;
  readonly controlUnavailableSessions: Set<string>;
  readonly queuedControlMessages: ScrcpyControlQueue;
  readonly streamSessions: ScrcpyStreamSessionRegistry;

  streamRawVideoAttempt(
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
  ): Promise<ScrcpyAttemptResult>;
  collectCompatibilityProbe(
    udid: string,
    logPrefix: string,
  ): Promise<ScrcpyCompatibilityProbe | null>;
  sendCompatibilityStatus(
    sink: ScrcpyMediaSink,
    options: ScrcpyStreamOptions,
    details?: { message?: string; diagnostic?: string },
  ): void;
  closeSource(sessionId: string, code: number, reason: string): void;
  delay(ms: number): Promise<unknown>;
  rawAudioAvailable(): boolean;
  streamControlEnabled(options: ScrcpyStreamOptions): boolean;
  runInBackground(
    operation: Promise<unknown> | undefined,
    description: string,
  ): void;

  createScid(): string;
  startServer(
    options: ScrcpyStreamOptions,
    scid: string,
    socketName: string,
    tunnelMode: ScrcpyTunnelMode,
    serverClasspath: string,
  ): ScrcpyServerLaunch;
  pipeServerLogs(
    child: AdbChildProcess,
    logPrefix: string,
    onLine?: (line: string) => void,
  ): void;
  stopDetachedServer(
    udid: string,
    scid: string,
    logPrefix: string,
  ): Promise<void>;
  maybeLogDeviceDiagnostics(
    udid: string,
    logPrefix: string,
    reason: string,
  ): Promise<void>;
  shouldCollectDeviceDiagnostics(reason: string): boolean;
  createReverseSocketAcceptor(): Promise<ReverseSocketAcceptor>;
  connectToDirectAdbConnection(
    udid: string,
    logPrefix?: string,
  ): Promise<DirectAdbConnection>;
  connectToDirectAdbVideoSocket(
    connection: DirectAdbConnection,
    socketName: string,
    shouldAbort?: () => Error | null,
  ): Promise<ForwardedVideoSocket>;
  connectToDirectAdbSocket(
    connection: DirectAdbConnection,
    socketName: string,
    label: string,
    timeoutMs?: number,
  ): Promise<ScrcpySocket>;
  connectToForwardedSocket(
    port: number,
    settings?: {
      timeoutMs?: number;
      handshake?: boolean;
      shouldAbort?: () => Error | null;
    },
  ): Promise<ForwardedVideoSocket>;
  flushQueuedControlMessages(sessionId: string): void;
  clearVideoReset(source: ActiveScrcpySource): void;
  observeVideoReset(source: ActiveScrcpySource, packet: ScrcpyPacket): void;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
