import type { Logger } from "@nestjs/common";
import type { AdbChildProcess, AdbService } from "../adb/adb.service";
import type { SidecarConfigService } from "../shared/sidecar-config.service";
import type { ScrcpyCompatibilityProbe } from "./scrcpy-compatibility";
import type { ScrcpyControlRegistry } from "./scrcpy-control-registry";
import type { ScrcpyDeviceDiagnostics } from "./scrcpy-device-diagnostics";
import type { ScrcpyLivePointers } from "./scrcpy-live-pointers";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import type { ScrcpyServerLauncher } from "./scrcpy-server-launcher";
import type { ScrcpySocketConnector } from "./scrcpy-socket-connector";
import type { ScrcpySourceStream } from "./scrcpy-source-stream";
import type { ScrcpyStreamSessionRegistry } from "./scrcpy-stream-session-registry";
import type { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import type {
  ScrcpyAttemptResult,
  ScrcpySocket,
  ScrcpyStreamOptions,
  SharedStreamProfile,
} from "./scrcpy.types";

export const SCRCPY_LOCALHOST = "127.0.0.1";
/** Every scrcpy collaborator logs under the service's context. */
export const SCRCPY_LOG_CONTEXT = "ScrcpyService";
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
  profile: SharedStreamProfile;
  /** Viewers that asked for the running settings. */
  profileViewers: number;
  profileTimer?: NodeJS.Timeout;
  /**
   * Opened by ScrcpyService.prewarmStream and not yet joined by a consumer.
   * Lets its run start without one; the idle timer still closes it.
   */
  prewarmed?: boolean;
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
 * What a source run and its capture attempts use from ScrcpyService: the
 * injected collaborators plus the source-level operations. The service binds
 * each operation late, so an attempt always calls its current implementation.
 */
export interface ScrcpyAttemptHost {
  readonly adb: AdbService;
  readonly config: SidecarConfigService;
  readonly logger: Logger;
  readonly sources: ReadonlyMap<string, ActiveScrcpySource>;
  readonly controls: ScrcpyControlRegistry;
  readonly streamSessions: ScrcpyStreamSessionRegistry;
  readonly launcher: ScrcpyServerLauncher;
  readonly sockets: ScrcpySocketConnector;
  readonly diagnostics: ScrcpyDeviceDiagnostics;

  streamRawVideoAttempt(
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
  ): Promise<ScrcpyAttemptResult>;
  closeSource(sessionId: string, code: number, reason: string): void;
  delay(ms: number): Promise<unknown>;
  rawAudioAvailable(): boolean;
  runInBackground(
    operation: Promise<unknown> | undefined,
    description: string,
  ): void;
  clearVideoReset(source: ActiveScrcpySource): void;
  observeVideoReset(source: ActiveScrcpySource, packet: ScrcpyPacket): void;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
