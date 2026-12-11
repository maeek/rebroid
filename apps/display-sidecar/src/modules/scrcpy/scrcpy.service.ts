import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from "@nestjs/common";
import { createServer, Server, Socket } from "node:net";
import { AdbService } from "../adb/adb.service";
import type { AdbChildProcess } from "../adb/adb.service";
import { type ViewerCommand } from "@rebroid/android-application-core/viewer-control";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { DirectAdbConnection } from "./direct-adb-connection";
import {
  MAX_LIVE_POINTERS,
  SCRCPY_TOUCH_EVENT_BYTES,
  ScrcpyControlCodec,
} from "./scrcpy-control-codec";
import { ScrcpyLivePointers } from "./scrcpy-live-pointers";
import {
  isAudioEncoderInstalled,
  startScrcpyAudioEncoder,
  type ScrcpyAudioEncoder,
} from "./scrcpy-audio-encoder";
import { ScrcpyControlDispatchError } from "./scrcpy-control-dispatch-error";
import {
  confirmScrcpyControlWrite,
  SCRCPY_CONTROL_DISPATCH_TIMEOUT_MS,
  ScrcpyControlQueue,
} from "./scrcpy-control-queue";
import {
  audioConfigurationFailureReason,
  compatibilityModeMessage,
  compatibilityProbeServices,
  compatibilityProbeSummary,
  displayDiagnosticPattern,
  initialScrcpyAudioCodec,
  latestCompatibilityDiagnostic,
  parseCompatibilityProbe,
  planScrcpyInitialRetry,
  planScrcpyRestart,
  planScrcpyRestartBackoff,
  type ScrcpyCompatibilityProbe,
} from "./scrcpy-compatibility";
import {
  SCRCPY_CODEC_H264,
  SCRCPY_CODEC_OPUS,
  ScrcpyPacketParser,
} from "./scrcpy-packet-parser";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import {
  isRetiredScrcpyJar,
  listExternalScrcpyJars,
  scrcpyServerJar,
} from "./scrcpy-server-jar";
import { buildScrcpyServerOptions } from "./scrcpy-server-options";
import { ScrcpyStreamLiveness } from "./scrcpy-stream-liveness";
import { ScrcpyStreamSessionRegistry } from "./scrcpy-stream-session-registry";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import { ScrcpyVideoPacketStats } from "./scrcpy-video-packet-stats";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { closeReason, isolate } from "../shared/fault-isolation";
import {
  ForwardedVideoSocket,
  ScrcpyAudioPacket,
  ScrcpyAttemptResult,
  ScrcpyMediaSink,
  ScrcpySocket,
  ScrcpyStreamAttachment,
  ScrcpyStreamOptions,
  ScrcpyTunnelMode,
} from "./scrcpy.types";
import type {
  KeyboardControlPayload,
  ScrollControlPayload,
  TouchControlPayload,
} from "../shared/display-control.types";

const LOCALHOST = "127.0.0.1";
const SOCKET_CONNECT_TIMEOUT_MS = 10_000;
const STREAM_HEARTBEAT_INTERVAL_MS = 5_000;
const SCRCPY_CONNECT_RETRY_DELAY_MS = 100;
const REVERSE_SOCKET_ACCEPT_TIMEOUT_MS = 5_000;
const AUXILIARY_SOCKET_CONNECT_TIMEOUT_MS = 2_000;
const SCRCPY_LOGCAT_INTERVAL_MS = 10_000;
const DEVICE_MESSAGE_CLIPBOARD = 0;
const DEVICE_MESSAGE_ACK_CLIPBOARD = 1;
const MINIMUM_SCRCPY_SERVER_MAJOR = 4;
const COMPATIBILITY_PROBE_LOGCAT_LINES = 220;
const SOURCE_IDLE_GRACE_MS = 30_000;
const VIDEO_RESET_MIN_INTERVAL_MS = 1_000;
const SCRCPY_CONTROL_RESET_VIDEO = 17;
const COMPATIBILITY_PROBE_PROPERTIES = [
  "ro.build.version.release",
  "ro.build.version.sdk",
  "ro.product.brand",
  "ro.product.model",
  "ro.build.id",
  "ro.redroid.version",
  "ro.build.flavor",
] as const;
interface ActiveControlSocket {
  socket: ScrcpySocket;
  udid: string;
  stopAttempt: (reason?: string) => Promise<void>;
  captureReady: boolean;
  resetDispatchPending: boolean;
  pointers?: ScrcpyLivePointers;
}

interface ScrcpyServerLaunch {
  process: AdbChildProcess;
  detached: boolean;
}

interface ReverseSocketAcceptor {
  port: number;
  acceptSocket: (timeoutMs?: number) => Promise<Socket>;
  stopAccepting: () => void;
  close: () => Promise<void>;
}

interface ActiveScrcpySource {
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

@Injectable()
export class ScrcpyService implements OnModuleDestroy {
  private readonly logger = new Logger(ScrcpyService.name);
  private readonly controlCodec = new ScrcpyControlCodec();
  private readonly controlSockets = new Map<string, ActiveControlSocket>();
  private readonly controlUnavailableSessions = new Set<string>();
  private readonly queuedControlMessages = new ScrcpyControlQueue();
  private readonly lastLogcatDiagnosticsAt = new Map<string, number>();
  private readonly streamSessions = new ScrcpyStreamSessionRegistry();
  private readonly sources = new Map<string, ActiveScrcpySource>();

  private audioEncoderInstalled: boolean | undefined;

  constructor(
    private readonly adb: AdbService,
    private readonly config: SidecarConfigService,
  ) {}

  attachStream(
    options: ScrcpyStreamOptions,
    mode: "bootstrap" | "media" = "media",
  ): ScrcpyStreamAttachment {
    this.assertCompatibleScrcpyServerVersion();
    const profileKey = this.streamProfileKey(options);
    let source = this.sources.get(options.sessionId);
    if (source && source.profileKey !== profileKey) {
      if (source.stream.consumerCount() > 0) {
        throw new ConflictException({
          statusCode: 409,
          code: "display_profile_in_use",
          message: "This display is already streaming with different settings.",
        });
      }
      this.closeSource(
        options.sessionId,
        1012,
        "Display encoder profile changed",
      );
      source = undefined;
    }

    if (!source) {
      const stream = new ScrcpySourceStream(
        () => this.armSourceIdleTimer(options.sessionId),
        () => this.cancelSourceIdleTimer(options.sessionId),
        (reason) => this.requestVideoReset(options.sessionId, reason),
      );
      source = {
        profileKey,
        stream,
        compatibility: this.collectCompatibilityProbe(
          options.udid,
          `scrcpy:${options.udid}:${options.sessionId}`,
        ),
        idleTimer: null,
        resetTimer: null,
        resetWatchdog: new ScrcpyVideoResetWatchdog(),
        resetPending: false,
        resetReason: "",
        resetGeneration: 0,
        resetCount: 0,
        lastResetAt: 0,
        resetStartedAt: 0,
      };
      this.sources.set(options.sessionId, source);
      const sourceOptions: ScrcpyStreamOptions = {
        ...options,
        sink: stream,
        onActivity: () => {
          if (stream.consumerCount() > 0) {
            options.onActivity?.();
          }
        },
      };
      void this.runSource(sourceOptions, source)
        .then(() => {
          if (this.sources.get(options.sessionId) === source) {
            this.closeSource(
              options.sessionId,
              1011,
              "scrcpy source stopped unexpectedly",
            );
          }
        })
        .catch((error) => {
          if (this.sources.get(options.sessionId) !== source) {
            return;
          }
          this.logger.warn(
            `[scrcpy:${options.udid}:${options.sessionId}] source failed: ${this.errorMessage(error)}`,
          );
          this.closeSource(
            options.sessionId,
            1011,
            closeReason(this.errorMessage(error)),
          );
        });
    }

    const { stream, compatibility } = source;
    const attachment = stream.attach(options.sink, { mode });
    return {
      ...attachment,
      awaitVideoBootstrap: async (timeoutMs) => {
        await compatibility;
        if (!stream.isOpen() || !options.sink.isOpen()) {
          throw new Error("scrcpy source closed before video bootstrap");
        }
        return attachment.awaitVideoBootstrap(timeoutMs);
      },
    };
  }

  private async runSource(
    options: ScrcpyStreamOptions,
    source: ActiveScrcpySource,
  ) {
    let clientClosed = false;
    let stopCurrentAttempt: (() => Promise<void>) | null = null;
    let streamedOnce = false;
    let restartAttempt = 0;
    let effectiveOptions = this.streamSessions.beginStream({
      ...options,
      constrainedBaseline: this.config.externalAdbEnabled,
      requestedProfile: {
        codec: options.codec,
        maxSize: options.maxSize,
        maxFps: options.maxFps,
        bitrate: options.bitrate,
        iFrameInterval: options.iFrameInterval ?? 1,
        audio: options.audio,
        control: options.control ?? true,
      },
    });
    const compatibilityProbe = await source.compatibility;
    if (!source.stream.isOpen()) return;
    if (effectiveOptions.audio && effectiveOptions.audioCodec === undefined) {
      effectiveOptions = {
        ...effectiveOptions,
        audioCodec: initialScrcpyAudioCodec(
          compatibilityProbe,
          this.rawAudioAvailable(),
        ),
      };
    }
    if (source.stream.consumerCount() === 0) {
      this.closeSource(
        options.sessionId,
        1000,
        "Display source has no consumers",
      );
      return;
    }
    this.sendCompatibilityStatus(options.sink, effectiveOptions, {
      message: compatibilityProbeSummary(compatibilityProbe),
    });

    options.sink.onClose((code, reason) => {
      clientClosed = true;
      this.logger.debug(
        `[scrcpy:${options.udid}:${options.sessionId}] stream client closed code=${code ?? "unknown"} reason=${reason?.toString() || ""}`,
      );
      this.runInBackground(
        stopCurrentAttempt?.(),
        `[scrcpy:${options.udid}:${options.sessionId}] client close cleanup`,
      );
    });

    const logPrefix = `[scrcpy:${options.udid}:${options.sessionId}]`;
    const backoff = (durationMs?: number) => {
      const next = planScrcpyRestartBackoff(restartAttempt, durationMs);
      restartAttempt = next.attempt;
      return next.delayMs;
    };
    const reconnect = async (cause: string, durationMs?: number) => {
      const delayMs = backoff(durationMs);
      this.logger.debug(
        `${logPrefix} restarting display stream after${cause}; delayMs=${delayMs}`,
      );
      this.sendJson(options.sink, {
        type: "reconnecting",
        message: "Reconnecting live display...",
      });
      await this.delay(delayMs);
    };

    while (!clientClosed && options.sink.isOpen()) {
      try {
        const result = await this.streamRawVideoAttempt(
          effectiveOptions,
          (stop) => {
            stopCurrentAttempt = stop;
          },
        );
        stopCurrentAttempt = null;
        if (clientClosed || !options.sink.isOpen()) return;

        streamedOnce = true;
        const restart = planScrcpyRestart(
          effectiveOptions,
          result,
          this.streamSessions.isAudioDisabled(effectiveOptions.sessionId),
          this.streamSessions.usesRawAudio(effectiveOptions.sessionId),
        );
        effectiveOptions = restart.options;
        if (restart.switchesToRawAudio) {
          this.logger.debug(
            `${logPrefix} retrying with raw audio encoded by the sidecar`,
          );
        }
        if (restart.disablesAudio) {
          this.streamSessions.markAudioDisabled(effectiveOptions.sessionId);
          this.sendCompatibilityStatus(options.sink, effectiveOptions);
          this.logger.debug(
            `${logPrefix} Android audio configuration failed; retrying with video only`,
          );
          this.sendJson(options.sink, {
            type: "audio-disabled",
            message:
              "Android audio capture failed; continuing with video only.",
          });
        }
        await reconnect(`: ${result.reason}`, result.durationMs);
      } catch (error) {
        stopCurrentAttempt = null;
        if (clientClosed || !options.sink.isOpen()) return;
        if (streamedOnce) {
          await reconnect(` setup failure: ${this.errorMessage(error)}`);
          continue;
        }

        const diagnostics = await this.collectCompatibilityProbe(
          options.udid,
          `scrcpy:${options.udid}:${options.sessionId}`,
        ).catch(() => compatibilityProbe);
        if (clientClosed || !options.sink.isOpen()) return;
        const retry = planScrcpyInitialRetry(
          effectiveOptions,
          this.errorMessage(error),
          diagnostics,
          this.rawAudioAvailable(),
        );
        if (!retry) throw error;

        effectiveOptions = retry.options;
        if (retry.disablesAudio) {
          this.streamSessions.markAudioDisabled(effectiveOptions.sessionId);
        }
        const delayMs = backoff();
        this.logger.debug(
          `${logPrefix} initial display stream setup failed: ${this.errorMessage(error)}; retrying with ${retry.description}; delayMs=${delayMs}`,
        );
        if (retry.disablesAudio) {
          this.sendJson(options.sink, {
            type: "audio-disabled",
            message:
              "Android could not configure the audio stream; continuing with video only.",
          });
        }
        const diagnostic = latestCompatibilityDiagnostic(diagnostics);
        this.sendCompatibilityStatus(options.sink, effectiveOptions, {
          message: compatibilityProbeSummary(diagnostics),
          diagnostic,
        });
        this.sendJson(options.sink, {
          type: "reconnecting",
          message: retry.reconnectMessage,
          diagnostic,
        });
        await this.delay(delayMs);
      }
    }
  }

  closeSession(sessionId: string) {
    this.closeSource(sessionId, 4404, "Display session not found.");
    this.streamSessions.closeSession(sessionId);
  }

  requestVideoReset(sessionId: string, reason: string): boolean {
    const source = this.sources.get(sessionId);
    const active = this.controlSockets.get(sessionId);
    if (!source || !source.stream.isOpen() || !active?.captureReady) {
      return false;
    }
    if (source.resetWatchdog.pending || active.resetDispatchPending)
      return true;
    source.resetPending = true;
    source.resetReason = reason.slice(0, 120);
    this.scheduleVideoReset(sessionId, source);
    return true;
  }

  onModuleDestroy(): void {
    for (const sessionId of [...this.sources.keys()]) {
      this.closeSource(sessionId, 1001, "Display sidecar shutting down");
    }
  }

  async recoverExternalUploads(
    attachmentId: string,
    isAttached: (id: string) => boolean,
  ) {
    const secret = this.config.sharedSecret;
    if (!this.config.externalAdbEnabled || !secret) return;
    try {
      const { stdout } = await this.adb.shell(
        attachmentId,
        [listExternalScrcpyJars],
        3_000,
      );
      const retired = stdout.split(/\r?\n/).filter((path) =>
        isRetiredScrcpyJar(path, secret, isAttached),
      );
      // Keep each ADB shell command short, even after many interrupted uploads.
      for (let index = 0; index < retired.length; index += 16) {
        await this.adb.shell(
          attachmentId,
          ["rm", "-f", ...retired.slice(index, index + 16)],
          3_000,
        );
      }
    } catch {
      this.logger.warn(
        "Temporary display file cleanup will retry on the next verified connection.",
      );
    }
  }

  serverVersion() {
    return this.config.scrcpyVersion;
  }

  private rawAudioAvailable(): boolean {
    this.audioEncoderInstalled ??= isAudioEncoderInstalled(
      this.config.audioEncoderPath,
    );
    return this.audioEncoderInstalled;
  }

  private audioStreamLabel(options: ScrcpyStreamOptions) {
    if (!options.audio) return "";
    return options.audioCodec === "raw" ? " + raw audio (sidecar Opus)" : " + opus";
  }

  private async streamRawVideoAttempt(
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
  ): Promise<ScrcpyAttemptResult> {
    const mode = this.config.externalAdbEnabled
      ? "forward"
      : this.config.scrcpyTunnelMode;
    if (mode) {
      return this.streamRawVideoAttemptWithTunnel(options, registerStop, mode);
    }

    // Preserve the known-good startup path. Reverse tunneling changes scrcpy
    // server/socket timing enough to break some Redroid starts, so it remains
    // an explicit SCRCPY_TUNNEL_MODE=reverse override rather than auto-first.
    try {
      return await this.streamRawVideoAttemptWithTunnel(
        options,
        registerStop,
        "direct",
      );
    } catch (error) {
      if (!options.sink.isOpen()) throw error;
      this.logger.debug(
        `[scrcpy:${options.udid}:${options.sessionId}] direct tunnel failed, falling back to next tunnel: ${this.errorMessage(error)}`,
      );
    }
    return this.streamRawVideoAttemptWithTunnel(options, registerStop, "forward");
  }

  private async streamRawVideoAttemptWithTunnel(
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
    tunnelMode: ScrcpyTunnelMode,
  ): Promise<ScrcpyAttemptResult> {
    const { sessionId, sink, udid } = options;
    const scid = this.createScid();
    const socketName = `scrcpy_${scid}`;
    const localSocket = `localabstract:${socketName}`;
    // scrcpy unlinks its own classpath. Concurrent captures need separate files.
    const serverJar = scrcpyServerJar(
      udid,
      this.config.externalAdbEnabled ? this.config.sharedSecret : undefined,
    );
    const logPrefix = `scrcpy:${udid}:${scid}`;
    const startedAt = Date.now();
    const videoStats = new ScrcpyVideoPacketStats();
    let serverPushStarted = false;
    let localPort = 0;
    let reverseAcceptor: ReverseSocketAcceptor | null = null;
    let directConnection: DirectAdbConnection | null = null;
    let serverLaunch: ScrcpyServerLaunch | null = null;
    let streamSocket: ScrcpySocket | null = null;
    let audioSocket: ScrcpySocket | null = null;
    let audioEncoder: ScrcpyAudioEncoder | null = null;
    let controlSocket: ScrcpySocket | null = null;
    let liveness: ScrcpyStreamLiveness | null = null;
    let heartbeatTimer: NodeJS.Timeout | null = null;
    let bytesForwarded = 0;
    let forwardActive = false;
    let reverseActive = false;
    let released = false;
    let resolveAttempt: ((result: ScrcpyAttemptResult) => void) | null = null;
    let launcherFailure: Error | null = null;
    let actualEncoder =
      this.config.scrcpyVideoEncoder ?? "scrcpy-android-mediacodec";
    const activeSource = this.sources.get(sessionId);
    const source = activeSource?.stream === sink ? activeSource : undefined;
    const ownsSource = () =>
      source !== undefined && this.sources.get(sessionId) === source;
    const assertOwnsSource = () => {
      if (!ownsSource()) throw new Error("Display source was replaced.");
    };
    const markControlUnavailable = () => {
      this.controlUnavailableSessions.add(sessionId);
      this.queuedControlMessages.discard(sessionId);
    };
    const background = (operation: Promise<unknown>, label: string) =>
      this.runInBackground(operation, `[${logPrefix}] ${label}`);
    const removeTunnel = async (
      kind: string,
      remove: () => Promise<unknown>,
      stage: string,
    ) => {
      try {
        await remove();
      } catch (error) {
        this.logger.debug(
          `[${logPrefix}] adb ${kind} cleanup skipped${stage}: ${this.errorMessage(error)}`,
        );
      }
    };
    const removeTunnels = async (stage = "") => {
      if (forwardActive) {
        const port = localPort;
        await removeTunnel("forward", () => this.adb.removeForward(udid, port), stage);
        forwardActive = false;
      }
      if (reverseActive) {
        await removeTunnel("reverse", () => this.adb.removeReverse(udid, localSocket), stage);
        reverseActive = false;
      }
    };
    source?.stream.setActualEncoder(actualEncoder);

    const cleanup = async (reason = "display stream stopped") => {
      if (released) return;
      released = true;
      source?.stream.invalidateVideoBootstrap();
      if (source) this.clearVideoReset(source);

      this.logger.debug(
        `[${logPrefix}] closing scrcpy attempt: ${reason}; bytes=${bytesForwarded}; mediaPackets=${videoStats.mediaPackets}; keyframes=${videoStats.keyFrames}; configPackets=${videoStats.configPackets}; durationMs=${Date.now() - startedAt}; sinkOpen=${sink.isOpen()}; queues=${JSON.stringify(sink.snapshot())}`,
      );
      if (this.shouldCollectDeviceDiagnostics(reason)) {
        background(
          this.maybeLogDeviceDiagnostics(udid, logPrefix, reason),
          "device diagnostics",
        );
      }

      streamSocket?.destroy();
      audioSocket?.destroy();
      audioEncoder?.close();
      audioEncoder = null;
      controlSocket?.destroy();
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = null;
      liveness?.stop();
      liveness = null;
      directConnection?.destroy();
      if (ownsSource()) {
        this.controlSockets.delete(sessionId);
        this.controlUnavailableSessions.delete(sessionId);
      }
      serverLaunch?.process.kill("SIGTERM");
      if (serverLaunch?.detached) {
        background(
          this.stopDetachedServer(udid, scid, logPrefix),
          "detached server cleanup",
        );
      }
      await removeTunnels();
      await reverseAcceptor?.close();
      if (serverPushStarted) {
        // Also remove partial uploads and jars whose server never started.
        await this.adb.shell(udid, ["rm", "-f", serverJar], 3_000).catch(() => {
          this.logger.warn(
            `[${logPrefix}] Could not confirm removal of temporary scrcpy server ${serverJar}`,
          );
        });
      }
      resolveAttempt?.({
        reason,
        durationMs: Date.now() - startedAt,
        bytesForwarded,
      });
    };

    try {
      assertOwnsSource();
      this.controlUnavailableSessions.delete(sessionId);
      await this.adb.ensureConnected(udid);
      assertOwnsSource();
      serverPushStarted = true;
      await this.adb.pushFile(udid, this.config.scrcpyServerPath, serverJar);
      assertOwnsSource();
      if (tunnelMode === "reverse") {
        reverseAcceptor = await this.createReverseSocketAcceptor();
        localPort = reverseAcceptor.port;
        await this.adb.reverse(udid, localSocket, `tcp:${localPort}`);
        reverseActive = true;
      } else if (tunnelMode === "forward") {
        localPort = await this.adb.forwardToAvailablePort(udid, localSocket);
        forwardActive = true;
      }

      assertOwnsSource();
      const launch = this.startServer(
        options,
        scid,
        socketName,
        tunnelMode,
        serverJar,
      );
      serverLaunch = launch;
      // Without a listener a failed spawn (EAGAIN, EMFILE, ENOMEM) throws out of the event loop.
      launch.process.on("error", (error) => {
        const reason = `display server launcher failed: ${error.message}`;
        launcherFailure ??= new Error(reason);
        if (resolveAttempt && !released) background(cleanup(reason), "cleanup");
      });
      this.pipeServerLogs(launch.process, logPrefix, (line) => {
        const encoder = line.match(/(?:video\s+)?encoder:\s*([^,;]+)/i)?.[1];
        if (!encoder) return;
        actualEncoder = encoder.trim().slice(0, 160);
        source?.stream.setActualEncoder(actualEncoder);
        this.sendJson(sink, { type: "encoder", name: actualEncoder });
      });
      if (launch.detached) {
        launch.process.once("close", (code, signal) => {
          if (!code) return;
          const reason = `display server launcher exited with code ${code}${signal ? ` signal ${signal}` : ""}`;
          launcherFailure = new Error(reason);
          background(
            this.maybeLogDeviceDiagnostics(udid, logPrefix, reason),
            "launcher diagnostics",
          );
          if (resolveAttempt && !released) background(cleanup(reason), "cleanup");
        });
      }
      if (tunnelMode === "direct") {
        directConnection = await this.connectToDirectAdbConnection(
          udid,
          logPrefix,
        );
      }

      // Sockets are acquired in scrcpy's order: video, then audio, then control.
      const openAuxiliarySocket = async (
        label: "audio" | "control",
      ): Promise<ScrcpySocket> => {
        if (tunnelMode === "reverse") {
          return reverseAcceptor!.acceptSocket(REVERSE_SOCKET_ACCEPT_TIMEOUT_MS);
        }
        if (tunnelMode === "direct") {
          return this.connectToDirectAdbSocket(
            directConnection!,
            socketName,
            label,
            AUXILIARY_SOCKET_CONNECT_TIMEOUT_MS,
          );
        }
        const connected = await this.connectToForwardedSocket(localPort, {
          timeoutMs: AUXILIARY_SOCKET_CONNECT_TIMEOUT_MS,
        });
        return connected.socket;
      };
      let connectedVideo: ForwardedVideoSocket;
      if (tunnelMode === "reverse") {
        connectedVideo = {
          socket: await reverseAcceptor!.acceptSocket(
            REVERSE_SOCKET_ACCEPT_TIMEOUT_MS,
          ),
          initialPayload: Buffer.alloc(0),
        };
      } else if (tunnelMode === "direct") {
        connectedVideo = await this.connectToDirectAdbVideoSocket(
          directConnection!,
          socketName,
          () => launcherFailure,
        );
      } else {
        connectedVideo = await this.connectToForwardedSocket(localPort, {
          handshake: true,
          shouldAbort: () => launcherFailure,
        });
      }
      const videoSocket = connectedVideo.socket;
      streamSocket = videoSocket;
      if (options.audio) {
        audioSocket = await this.connectOptionalSocket(logPrefix, "audio", () =>
          openAuxiliarySocket("audio"),
        );
      }
      if (this.streamControlEnabled(options)) {
        controlSocket = await this.connectOptionalSocket(
          logPrefix,
          "control",
          () => openAuxiliarySocket("control"),
        );
        if (controlSocket) {
          controlSocket.setNoDelay(true);
          controlSocket.on("data", () => undefined);
        } else if (ownsSource()) {
          markControlUnavailable();
        }
      } else if (this.config.scrcpyControlChannel && ownsSource()) {
        markControlUnavailable();
      }

      await removeTunnels(" after connect");
      await reverseAcceptor?.stopAccepting();
      assertOwnsSource();
      if (videoSocket.destroyed) {
        throw new Error("scrcpy video socket closed during startup.");
      }

      const activeControl: ActiveControlSocket | null = controlSocket
        ? {
            socket: controlSocket,
            udid,
            stopAttempt: cleanup,
            captureReady: false,
            resetDispatchPending: false,
          }
        : null;
      if (activeControl) {
        this.controlSockets.set(sessionId, activeControl);
        this.flushQueuedControlMessages(sessionId);
      }
      if (options.audio && !audioSocket) {
        this.streamSessions.markAudioDisabled(sessionId);
        this.sendJson(sink, {
          type: "audio-disabled",
          message:
            "The scrcpy audio connection could not be established; continuing with video only.",
        });
      }
      options.onActivity?.();
      assertOwnsSource();

      const profile = {
        codec: options.codec,
        maxSize: options.maxSize,
        maxFps: options.maxFps,
        bitrate: options.bitrate,
        iFrameInterval: options.iFrameInterval ?? 1,
        audio: options.audio,
        control: this.streamControlEnabled(options),
      };
      this.sendJson(sink, {
        type: "ready",
        adapter: "scrcpy-server-v4-rbd1",
        protocolVersion: 1,
        codec: options.codec,
        encoder: actualEncoder,
        scrcpyVersion: this.config.scrcpyVersion,
        sessionId,
        udid,
        requestedProfile: options.requestedProfile ?? profile,
        effectiveProfile: { ...profile, tunnel: tunnelMode },
        sourceAttemptId: this.sources.get(sessionId)?.stream.sourceAttemptId,
        encoderResetCount: this.sources.get(sessionId)?.resetCount ?? 0,
        downgradeReason:
          options.compatibilityMode === "normal"
            ? null
            : options.compatibilityMode,
      });

      heartbeatTimer = setInterval(() => {
        isolate(`${logPrefix} heartbeat`, () => {
          options.onActivity?.();
          this.sendJson(sink, { type: "heartbeat" });
        });
      }, STREAM_HEARTBEAT_INTERVAL_MS);
      heartbeatTimer.unref?.();

      const forwardVideoPayload = (packet: ScrcpyPacket) => {
        options.onActivity?.();
        videoStats.record(packet);
        const { configPackets, mediaPackets, keyFrames } = videoStats;
        const bytes = packet.data.byteLength;
        if (packet.config && configPackets === 1) {
          this.logger.debug(
            `[${logPrefix}] first video config packet received; bytes=${bytes}`,
          );
        }
        // A control socket can open before scrcpy initializes the capture.
        if (activeControl && configPackets > 0 && !packet.config && packet.keyFrame) {
          activeControl.captureReady = true;
        }
        if (
          source &&
          activeControl &&
          this.controlSockets.get(sessionId) === activeControl
        ) {
          this.observeVideoReset(source, packet);
        }
        if (!packet.config) {
          if (mediaPackets === 1) {
            this.logger.debug(
              `[${logPrefix}] first video media packet received; keyFrame=${packet.keyFrame}; bytes=${bytes}`,
            );
          }
          if (packet.keyFrame && keyFrames === 1) {
            this.logger.debug(
              `[${logPrefix}] first video keyframe received; bytes=${bytes}; configPrepended=false`,
            );
          }
          liveness?.recordVideoPacket(packet);
        }
        if (!bytes || !sink.isOpen()) return;
        bytesForwarded += bytes;
        sink.writeVideo(packet, (error?: Error) => {
          if (error) {
            background(
              cleanup(`display video send failed: ${error.message}`),
              "video sink cleanup",
            );
          }
        });
      };
      const disableAudio = (reason: string) => {
        if (!audioSocket) return;
        this.streamSessions.markAudioDisabled(sessionId);
        this.logger.debug(`[${logPrefix}] ${reason}; continuing video only`);
        this.sendJson(sink, { type: "audio-disabled", message: reason });
        audioSocket.destroy();
        audioSocket = null;
        audioEncoder?.close();
        audioEncoder = null;
      };
      const rejectAudio = (error: unknown) => {
        const reason = `invalid audio stream: ${this.errorMessage(error)}`;
        if (
          reason === audioConfigurationFailureReason &&
          options.audioCodec !== "raw" &&
          this.rawAudioAvailable()
        ) {
          // scrcpy ends the whole server when its audio encoder fails, so the
          // fallback is a restart. Record it first: a racing socket close may
          // win the cleanup reason.
          this.streamSessions.useRawAudio(sessionId);
          this.logger.log(
            `[${logPrefix}] Android rejected Opus audio; restarting with raw audio encoded by the sidecar`,
          );
          background(cleanup(reason), "audio codec fallback cleanup");
          return;
        }
        disableAudio(reason);
      };
      const forwardAudioPayload = (packet: ScrcpyAudioPacket) => {
        options.onActivity?.();
        if (!sink.isOpen() || !audioSocket) return;
        bytesForwarded += packet.data.byteLength;
        sink.writeAudio(packet, (error?: Error) => {
          if (error) disableAudio(`display audio send failed: ${error.message}`);
        });
      };

      this.logger.log(
        `[${logPrefix}] streaming ${options.codec}${this.audioStreamLabel(options)} via ${tunnelMode} tunnel at maxSize=${options.maxSize}, maxFps=${options.maxFps}, bitrate=${options.bitrate}`,
      );

      return await new Promise<ScrcpyAttemptResult>((resolve) => {
        resolveAttempt = resolve;
        registerStop(cleanup);
        liveness = new ScrcpyStreamLiveness({
          onTimeout: (reason) => background(cleanup(reason), "cleanup"),
        });
        liveness.start();

        const videoParser = new ScrcpyPacketParser({
          expectedCodec: SCRCPY_CODEC_H264,
          allowSessionPackets: true,
          onPacket: forwardVideoPayload,
        });
        videoParser.push(connectedVideo.initialPayload);
        videoSocket.on("data", (chunk: Buffer) => {
          try {
            videoParser.push(chunk);
          } catch (error) {
            background(
              cleanup(`invalid video stream: ${this.errorMessage(error)}`),
              "video parser cleanup",
            );
          }
        });
        if (audioSocket) {
          const audioParser = new ScrcpyPacketParser({
            expectedCodec: SCRCPY_CODEC_OPUS,
            allowSessionPackets: false,
            onPacket: forwardAudioPayload,
            onDisabled: () => disableAudio("Android audio capture is unavailable"),
          });
          const parseOpus = (chunk: Buffer) => {
            try {
              audioParser.push(chunk);
            } catch (error) {
              rejectAudio(error);
            }
          };
          if (options.audioCodec === "raw") {
            // One encoder per source: every viewer shares its Opus output.
            const encoder = startScrcpyAudioEncoder({
              path: this.config.audioEncoderPath,
              onData: parseOpus,
              onFailure: (reason) => {
                if (audioEncoder !== encoder) return;
                audioEncoder = null;
                disableAudio(reason);
              },
            });
            audioEncoder = encoder;
            audioSocket.on("data", (chunk: Buffer) => encoder.write(chunk));
          } else {
            audioSocket.on("data", parseOpus);
          }
          audioSocket.resume();
        }
        videoSocket.resume();
        let controlReadBuffer = Buffer.alloc(0);
        controlSocket?.on("data", (chunk: Buffer) => {
          try {
            controlReadBuffer = this.forwardDeviceControlMessages(
              sink,
              sessionId,
              controlReadBuffer,
              chunk,
            );
          } catch (error) {
            // Device messages are advisory; drop the partial buffer and keep streaming.
            controlReadBuffer = Buffer.alloc(0);
            this.logger.warn(
              `[${logPrefix}] dropped device control messages: ${this.errorMessage(error)}`,
            );
          }
        });

        videoSocket.once("close", () => {
          background(
            cleanup("display stream socket closed"),
            "stream socket close cleanup",
          );
        });
        videoSocket.once("error", (error) => {
          background(
            cleanup(`display stream socket failed: ${error.message}`),
            "stream socket error cleanup",
          );
        });
        audioSocket?.once("error", (error) => {
          this.logger.debug(
            `[${logPrefix}] audio stream socket failed: ${error.message}`,
          );
        });
        const onControlLost = (detail: string) => {
          if (released || !ownsSource()) return;
          this.controlSockets.delete(sessionId);
          if (source) this.clearVideoReset(source);
          markControlUnavailable();
          this.logger.debug(
            `[${logPrefix}] display control ${detail}; continuing video with ADB control fallback`,
          );
        };
        controlSocket?.once("close", () => onControlLost("socket closed"));
        controlSocket?.once("error", (error) =>
          onControlLost(`socket failed: ${error.message}`),
        );
        if (!launch.detached) {
          launch.process.once("close", (code, signal) => {
            if (released) return;
            const reason = `display server exited with code ${code ?? 0}${signal ? ` signal ${signal}` : ""}`;
            background(
              this.maybeLogDeviceDiagnostics(udid, logPrefix, reason),
              "server exit diagnostics",
            );
            background(cleanup(reason), "cleanup");
          });
        }
      });
    } catch (error) {
      await cleanup(this.errorMessage(error));
      throw error;
    }
  }

  hasActiveControl(sessionId: string) {
    const active = this.controlSockets.get(sessionId);
    return Boolean(
      active && !active.socket.destroyed && active.socket.writable,
    );
  }

  shouldWaitForStreamControl(sessionId: string) {
    return (
      this.config.scrcpyControlChannel &&
      this.sources.has(sessionId) &&
      !this.controlUnavailableSessions.has(sessionId)
    );
  }

  private streamControlEnabled(options: ScrcpyStreamOptions) {
    return this.config.scrcpyControlChannel && options.control !== false;
  }

  sendViewerAction(sessionId: string, command: ViewerCommand) {
    const payloads = this.controlCodec.viewerActionPayloads(command);
    return payloads ? this.writeControlMessages(sessionId, payloads) : false;
  }

  sendKeyboardEvent(sessionId: string, event: KeyboardControlPayload) {
    const payloads = this.controlCodec.keyboardEventPayloads(event);
    return payloads ? this.writeControlMessages(sessionId, payloads) : true;
  }

  sendTouchEvent(sessionId: string, event: TouchControlPayload) {
    const payloads = this.controlCodec.touchEventPayloads(event);
    return payloads
      ? this.writeControlMessages(
          sessionId,
          payloads,
          event.action !== "pointer",
          event.action === "pointer" &&
            (event.eventType === "up" || event.eventType === "cancel"),
        )
      : false;
  }

  sendScrollEvent(sessionId: string, event: ScrollControlPayload) {
    return this.writeControlMessages(
      sessionId,
      [this.controlCodec.scrollEventPayload(event)],
      false,
    );
  }

  sendLivePointer(
    sessionId: string,
    event: TouchControlPayload,
    connection: AbortSignal,
  ) {
    const active = this.controlSockets.get(sessionId);
    if (!active || !active.captureReady) return false;
    if (!active.pointers) {
      const pointers = new ScrcpyLivePointers(
        (pointer, release) => {
          if (this.controlSockets.get(sessionId) !== active) return false;
          const payloads = this.controlCodec.touchEventPayloads(pointer);
          return payloads
            ? this.writeControlPayloads(active, payloads, undefined, release)
            : false;
        },
        () => this.sources.get(sessionId)?.stream.getVideoSize(),
      );
      active.socket.once("close", () => pointers.clear());
      active.pointers = pointers;
    }
    return active.pointers.dispatch(event, connection);
  }

  sendClipboard(sessionId: string, text: string, paste = false) {
    return this.writeControlMessages(sessionId, [
      this.controlCodec.clipboardPayload(text, paste),
    ]);
  }

  requestClipboard(sessionId: string, copySelection = false) {
    // COPY_KEY_COPY waits for Android to finish copying before it reads the clipboard.
    return this.writeControlMessages(sessionId, [Buffer.from([8, copySelection ? 1 : 0])], false);
  }

  private startServer(
    options: ScrcpyStreamOptions,
    scid: string,
    socketName: string,
    tunnelMode: ScrcpyTunnelMode,
    serverClasspath: string,
  ): ScrcpyServerLaunch {
    const serverOptions = buildScrcpyServerOptions(options, scid, tunnelMode, {
      version: this.config.scrcpyVersion,
      logLevel: this.config.scrcpyServerLogLevel,
      controlEnabled: this.streamControlEnabled(options),
      videoEncoder: this.config.scrcpyVideoEncoder,
      passive: this.config.externalAdbEnabled,
    });

    const serverCommand = [
      "app_process",
      "/",
      "com.genymobile.scrcpy.Server",
      ...serverOptions,
    ];

    const detached = this.shouldLaunchDetached(tunnelMode);
    const quoted = [
      `CLASSPATH=${this.shellQuote(serverClasspath)}`,
      ...serverCommand.map((part) => this.shellQuote(part)),
    ].join(" ");
    const shellCommand = detached
      ? [`trap '' HUP; ${quoted} </dev/null >/dev/null 2>&1 &`]
      : [`CLASSPATH=${serverClasspath}`, ...serverCommand];
    const command = ["-s", options.udid, "shell", ...shellCommand];
    this.logger.debug(
      `[scrcpy:${options.udid}:${socketName}] ${command.join(" ")}`,
    );
    return { process: this.adb.spawnAdb(command), detached };
  }

  private shouldLaunchDetached(tunnelMode: ScrcpyTunnelMode) {
    const launchMode = this.config.scrcpyServerLaunchMode;
    if (this.config.externalAdbEnabled || launchMode === "shell") return false;
    return launchMode === "detached" || tunnelMode !== "reverse";
  }

  private async stopDetachedServer(
    udid: string,
    scid: string,
    logPrefix: string,
  ) {
    try {
      await this.adb.shell(
        udid,
        [
          "sh",
          "-c",
          `pkill -f ${this.shellQuote(`com.genymobile.scrcpy.Server.*scid=${scid}`)} >/dev/null 2>&1 || true`,
        ],
        3_000,
      );
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] detached scrcpy cleanup skipped: ${this.errorMessage(error)}`,
      );
    }
  }

  private pipeServerLogs(
    child: AdbChildProcess,
    logPrefix: string,
    onLine?: (line: string) => void,
  ) {
    for (const stream of [child.stderr, child.stdout]) {
      stream.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString("utf8").split(/\r?\n/)) {
          if (!line.trim()) continue;
          onLine?.(line.trim());
          this.logger.debug(`[${logPrefix}] ${line}`);
        }
      });
    }
  }

  /**
   * Retries a forwarded TCP connection until it opens. With `handshake`, it
   * waits for scrcpy's dummy byte, which proves Android accepted the socket.
   */
  private connectToForwardedSocket(
    port: number,
    {
      timeoutMs = SOCKET_CONNECT_TIMEOUT_MS,
      handshake = false,
      shouldAbort = () => null,
    }: {
      timeoutMs?: number;
      handshake?: boolean;
      shouldAbort?: () => Error | null;
    } = {},
  ) {
    const startedAt = Date.now();
    const timedOut = () =>
      new Error(`Timed out connecting to scrcpy socket on ${LOCALHOST}:${port}`);

    return new Promise<ForwardedVideoSocket>((resolve, reject) => {
      const tryConnect = () => {
        const abortError = shouldAbort();
        if (abortError) return reject(abortError);

        const socket = new Socket();
        let settled = false;
        const fail = (error: Error) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          if (Date.now() - startedAt >= timeoutMs) reject(error);
          else setTimeout(tryConnect, SCRCPY_CONNECT_RETRY_DELAY_MS);
        };

        socket.once(handshake ? "data" : "connect", (chunk?: Buffer) => {
          if (settled) return;
          settled = true;
          // The parser takes over after auxiliary sockets and tunnel cleanup.
          if (handshake) socket.pause();
          socket.setTimeout(0);
          resolve({
            socket,
            initialPayload: chunk?.subarray(1) ?? Buffer.alloc(0),
          });
        });
        socket.once("close", () =>
          fail(
            new Error(
              `scrcpy socket closed before ${handshake ? "handshake" : "connect"} on ${LOCALHOST}:${port}`,
            ),
          ),
        );
        socket.once("error", fail);
        socket.setTimeout(Math.min(1_000, timeoutMs), () => fail(timedOut()));
        socket.connect(port, LOCALHOST);
      };

      tryConnect();
    });
  }

  private async connectOptionalSocket(
    logPrefix: string,
    label: string,
    connect: () => Promise<ScrcpySocket>,
  ) {
    try {
      return await connect();
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] scrcpy ${label} socket unavailable; continuing without ${label}: ${this.errorMessage(error)}`,
      );
      return null;
    }
  }

  private async connectToDirectAdbVideoSocket(
    connection: DirectAdbConnection,
    socketName: string,
    shouldAbort: () => Error | null = () => null,
  ): Promise<ForwardedVideoSocket> {
    const startedAt = Date.now();
    let lastError: unknown;

    while (Date.now() - startedAt < SOCKET_CONNECT_TIMEOUT_MS) {
      const abortError = shouldAbort();
      if (abortError) {
        throw abortError;
      }

      const socket = await this.connectToDirectAdbSocket(
        connection,
        socketName,
        "video",
      ).catch((error) => {
        lastError = error;
        return null;
      });
      if (!socket) {
        await this.delay(SCRCPY_CONNECT_RETRY_DELAY_MS);
        continue;
      }

      const connected = await this.readDirectDummyByte(
        socket,
        socketName,
      ).catch((error) => {
        lastError = error;
        socket.destroy();
        return null;
      });
      if (connected) {
        return connected;
      }

      await this.delay(SCRCPY_CONNECT_RETRY_DELAY_MS);
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(
          `Timed out connecting ADB local socket localabstract:${socketName}`,
        );
  }

  private readDirectDummyByte(
    socket: ScrcpySocket,
    socketName: string,
  ): Promise<ForwardedVideoSocket> {
    socket.pause();

    return new Promise((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        cleanup();
        queueMicrotask(() => socket.pause());
        resolve({
          socket,
          initialPayload: chunk.subarray(1),
        });
      };
      const onClose = () => {
        cleanup();
        reject(
          new Error(
            `scrcpy direct socket closed before handshake for ${socketName}`,
          ),
        );
      };
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            `Timed out waiting for scrcpy direct socket handshake for ${socketName}`,
          ),
        );
      }, SOCKET_CONNECT_TIMEOUT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        socket.removeListener?.("data", onData);
        socket.removeListener?.("close", onClose);
        socket.removeListener?.("error", onError);
      };

      socket.once("data", onData);
      socket.once("close", onClose);
      socket.once("error", onError);
      socket.resume();
    });
  }

  private connectToDirectAdbConnection(udid: string, logPrefix?: string) {
    const target = this.parseTcpAdbTarget(udid);
    if (!target) {
      throw new Error(
        `Direct ADB transport requires a TCP ADB target, got ${udid}`,
      );
    }

    return new DirectAdbConnection((message) => {
      if (logPrefix) {
        this.logger.debug(`[${logPrefix}] ${message}`);
      }
    }).connect(target.host, target.port);
  }

  private connectToDirectAdbSocket(
    connection: DirectAdbConnection,
    socketName: string,
    label: string,
    timeoutMs = SOCKET_CONNECT_TIMEOUT_MS,
  ): Promise<ScrcpySocket> {
    return connection
      .open(`localabstract:${socketName}`, label, timeoutMs)
      .then((connected) => connected.setNoDelay(true));
  }

  private parseTcpAdbTarget(udid: string) {
    const index = udid.lastIndexOf(":");
    if (index <= 0) {
      return null;
    }

    const port = Number(udid.slice(index + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      return null;
    }

    return {
      host: udid.slice(0, index),
      port,
    };
  }

  private createReverseSocketAcceptor() {
    return new Promise<ReverseSocketAcceptor>((resolve, reject) => {
      const server: Server = createServer();
      const accepted: Socket[] = [];
      let drained: Promise<void> | undefined;
      const waiters: Array<{
        resolve: (socket: Socket) => void;
        reject: (error: Error) => void;
      }> = [];

      const rejectWaiters = (error: Error) => {
        while (waiters.length) {
          waiters.shift()!.reject(error);
        }
      };
      const stopAccepting = () => {
        if (drained) return;
        rejectWaiters(new Error("scrcpy reverse socket acceptor closed"));
        for (const socket of accepted.splice(0)) {
          socket.destroy();
        }
        // Handed-off sockets belong to the attempt. Start closing the listener
        // without waiting for those sockets during startup.
        drained = new Promise<void>((resolve) => server.close(() => resolve()));
      };

      server.on("connection", (socket) => {
        // A device dropping before the attempt attaches its handlers would emit an unhandled
        // 'error'. The socket still closes, and the attempt sees that.
        socket.on("error", () => undefined);
        const waiter = waiters.shift();
        if (waiter) {
          waiter.resolve(socket);
          return;
        }
        accepted.push(socket);
      });
      server.on("error", (error) => {
        rejectWaiters(error);
        reject(error);
      });
      server.listen(0, LOCALHOST, () => {
        const address = server.address();
        const port =
          typeof address === "object" && address ? address.port : null;
        if (!port) {
          reject(new Error("Could not allocate a reverse tunnel TCP port."));
          return;
        }

        resolve({
          port,
          acceptSocket: (timeoutMs = SOCKET_CONNECT_TIMEOUT_MS) =>
            new Promise<Socket>((acceptResolve, acceptReject) => {
              if (drained) {
                acceptReject(
                  new Error("scrcpy reverse socket acceptor closed"),
                );
                return;
              }
              const socket = accepted.shift();
              if (socket) {
                acceptResolve(socket);
                return;
              }

              const waiter = {
                resolve: (socket: Socket) => {
                  clearTimeout(timer);
                  acceptResolve(socket);
                },
                reject: (error: Error) => {
                  clearTimeout(timer);
                  acceptReject(error);
                },
              };
              waiters.push(waiter);
              const timer = setTimeout(() => {
                const index = waiters.indexOf(waiter);
                if (index >= 0) {
                  waiters.splice(index, 1);
                  acceptReject(
                    new Error(
                      `Timed out waiting for scrcpy reverse socket on ${LOCALHOST}:${port}`,
                    ),
                  );
                }
              }, timeoutMs);
            }),
          stopAccepting,
          close: async () => {
            stopAccepting();
            await drained;
          },
        });
      });
    });
  }

  private createScid() {
    return Math.floor(Math.random() * 0x7fffffff)
      .toString(16)
      .padStart(8, "0");
  }

  private sendJson(sink: ScrcpyMediaSink, payload: unknown) {
    sink.sendStatus(payload);
  }

  private delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private runInBackground(
    operation: Promise<unknown> | undefined,
    description: string,
  ) {
    void operation?.catch((error) => {
      this.logger.warn(`${description} failed: ${this.errorMessage(error)}`);
    });
  }

  private assertCompatibleScrcpyServerVersion() {
    const version = this.config.scrcpyVersion.trim();
    const major = Number(version.split(".")[0]);
    if (!Number.isFinite(major) || major < MINIMUM_SCRCPY_SERVER_MAJOR) {
      throw new Error(
        `Display sidecar bundles scrcpy server ${version}; Rebroid display streaming requires scrcpy ${MINIMUM_SCRCPY_SERVER_MAJOR}.0 or newer.`,
      );
    }
  }

  private async collectCompatibilityProbe(
    udid: string,
    logPrefix: string,
  ): Promise<ScrcpyCompatibilityProbe | null> {
    try {
      const command = [
        'echo "== props =="',
        COMPATIBILITY_PROBE_PROPERTIES.map(
          (prop) =>
            `printf '${prop}='; getprop ${prop} 2>/dev/null || true; printf '\\n'`,
        ).join("; "),
        'echo "== services =="',
        `for svc in ${compatibilityProbeServices.join(" ")}; do if service check "$svc" 2>/dev/null | grep -qi found; then echo "$svc=found"; else echo "$svc=missing"; fi; done`,
        'echo "== encoders =="',
        'cmd media.codec list 2>/dev/null | grep -Ei "encoder|avc|hevc|h264|h265" | head -80 || dumpsys media.codec 2>/dev/null | grep -Ei "encoder|avc|hevc|h264|h265" | head -80 || true',
      ].join("; ");
      const [probeResult, logcatResult] = await Promise.allSettled([
        this.adb.shell(
          udid,
          // The ADB CLI joins the remote arguments into a single shell command.
          ["sh", "-c", this.shellQuote(command)],
          8_000,
        ),
        this.config.externalAdbEnabled
          ? Promise.resolve(null)
          : this.adb.logcat(udid, COMPATIBILITY_PROBE_LOGCAT_LINES),
      ]);

      const output =
        probeResult.status === "fulfilled" ? probeResult.value.stdout : "";
      const logcat =
        logcatResult.status === "fulfilled" ? logcatResult.value?.stdout ?? "" : "";
      const probe = parseCompatibilityProbe(output, logcat);
      this.logger.debug(
        `[${logPrefix}] Android display compatibility probe: ${compatibilityProbeSummary(probe)}`,
      );
      const diagnostic = latestCompatibilityDiagnostic(probe);
      if (diagnostic) {
        this.logger.debug(`[${logPrefix}] diagnostic: ${diagnostic}`);
      }
      return probe;
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] compatibility probe skipped: ${this.errorMessage(error)}`,
      );
      return null;
    }
  }

  private sendCompatibilityStatus(
    sink: ScrcpyMediaSink,
    options: ScrcpyStreamOptions,
    details: { message?: string; diagnostic?: string } = {},
  ) {
    this.sendJson(sink, {
      type: "compatibility",
      mode: options.compatibilityMode ?? "normal",
      control: this.streamControlEnabled(options),
      audio: options.audio,
      message:
        details.message ?? compatibilityModeMessage(options.compatibilityMode),
      diagnostic: details.diagnostic,
    });
  }

  private async maybeLogDeviceDiagnostics(
    udid: string,
    logPrefix: string,
    reason: string,
  ) {
    if (!this.config.scrcpyLogcatOnServerExit) {
      return;
    }

    const now = Date.now();
    const last = this.lastLogcatDiagnosticsAt.get(udid) ?? 0;
    if (now - last < SCRCPY_LOGCAT_INTERVAL_MS) {
      return;
    }
    this.lastLogcatDiagnosticsAt.set(udid, now);

    try {
      const result = await this.adb.logcat(udid, 350);
      const lines = result.stdout
        .split(/\r?\n/)
        .filter((line) => displayDiagnosticPattern.test(line))
        .slice(-80);

      if (!lines.length) {
        this.logger.debug(
          `[${logPrefix}] no relevant device logcat lines after ${reason}`,
        );
        return;
      }

      this.logger.debug(
        `[${logPrefix}] recent device diagnostics after ${reason}:\n${lines.map((line) => `[logcat] ${line}`).join("\n")}`,
      );
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] could not collect device diagnostics after ${reason}: ${this.errorMessage(error)}`,
      );
    }
  }

  private shouldCollectDeviceDiagnostics(reason: string) {
    if (this.config.externalAdbEnabled) return false;
    return (
      reason.startsWith("display server exited") ||
      reason.startsWith("display server launcher exited") ||
      reason.includes("display stream socket") ||
      reason.includes("display stream first keyframe") ||
      reason.includes("display control socket")
    );
  }

  private writeControlMessages(
    sessionId: string,
    payloads: Buffer[],
    queueOnReconnect = true,
    isPointerRelease = false,
  ) {
    const active = this.controlSockets.get(sessionId);
    if (active && !active.socket.destroyed && active.socket.writable) {
      return this.writeControlPayloads(
        active,
        payloads,
        undefined,
        isPointerRelease,
      );
    }
    if (queueOnReconnect && this.shouldWaitForStreamControl(sessionId)) {
      return this.queuedControlMessages.enqueue(sessionId, payloads);
    }
    return false;
  }

  private writeControlPayloads(
    { socket }: ActiveControlSocket,
    payloads: Buffer[],
    expiresAt = Date.now() + SCRCPY_CONTROL_DISPATCH_TIMEOUT_MS,
    isPointerRelease = false,
    onSubmit?: () => void,
  ): Promise<true> {
    // Keep a multi-message command together at admission so expiry cannot
    // drop the up phase of a tap after its down phase was submitted.
    const payload =
      payloads.length === 1 ? payloads[0]! : Buffer.concat(payloads);
    return new Promise<true>((resolve, reject) => {
      const complete = (error?: Error | null) => {
        if (!error) {
          resolve(true);
        } else {
          reject(
            error instanceof ScrcpyControlDispatchError
              ? error
              : new ScrcpyControlDispatchError(
                  "control_outcome_unknown",
                  "Live control disconnected during dispatch. The outcome is unknown.",
                ),
          );
        }
      };
      if (socket.writeControlBefore) {
        socket.writeControlBefore(
          payload,
          expiresAt,
          !isPointerRelease,
          complete,
          onSubmit,
        );
      } else if (
        expiresAt <= Date.now() ||
        socket.destroyed ||
        !socket.writable ||
        (socket instanceof Socket &&
          socket.writableNeedDrain &&
          (!isPointerRelease ||
            socket.writableLength >=
              socket.writableHighWaterMark +
                MAX_LIVE_POINTERS * SCRCPY_TOUCH_EVENT_BYTES))
      ) {
        reject(
          new ScrcpyControlDispatchError(
            "control_not_dispatched",
            "Live control socket is unavailable or backed up.",
          ),
        );
      } else {
        confirmScrcpyControlWrite(
          expiresAt,
          (written) => {
            onSubmit?.();
            socket.write(payload, written);
          },
          complete,
        );
      }
    });
  }

  private forwardDeviceControlMessages(
    sink: ScrcpyMediaSink,
    sessionId: string,
    pending: Buffer,
    chunk: Buffer,
  ) {
    let buffer = Buffer.concat([pending, chunk]);

    while (buffer.length > 0) {
      const type = buffer.readUInt8(0);

      if (type === DEVICE_MESSAGE_CLIPBOARD) {
        if (buffer.length < 5) {
          return buffer;
        }

        const length = buffer.readUInt32BE(1);
        if (buffer.length < 5 + length) {
          return buffer;
        }

        const text = buffer.subarray(5, 5 + length).toString("utf8");
        buffer = buffer.subarray(5 + length);
        this.sendJson(sink, {
          type: "clipboard",
          sessionId,
          text,
        });
        continue;
      }

      if (type === DEVICE_MESSAGE_ACK_CLIPBOARD) {
        if (buffer.length < 9) {
          return buffer;
        }

        buffer = buffer.subarray(9);
        continue;
      }

      this.logger.debug(
        `[scrcpy:${sessionId}] unsupported device control message ${type}; dropping ${buffer.length} bytes`,
      );
      return Buffer.alloc(0);
    }

    return buffer;
  }

  private flushQueuedControlMessages(sessionId: string) {
    const active = this.controlSockets.get(sessionId);
    if (!active || active.socket.destroyed || !active.socket.writable) {
      return;
    }

    const submitted = this.queuedControlMessages.flush(
      sessionId,
      (payloads, expiresAt) =>
        this.writeControlPayloads(active, payloads, expiresAt),
    );
    if (submitted > 0) {
      this.logger.debug(
        `[scrcpy:${active.udid}:${sessionId}] dispatching ${submitted} queued control messages`,
      );
    }
  }

  private streamProfileKey(options: ScrcpyStreamOptions): string {
    return JSON.stringify({
      udid: options.udid,
      codec: options.codec,
      displayId: options.displayId ?? null,
      newDisplay: options.newDisplay ?? null,
      maxSize: options.maxSize,
      maxFps: options.maxFps,
      bitrate: options.bitrate,
      audio: options.audio,
      control: options.control ?? true,
      iFrameInterval: options.iFrameInterval ?? 1,
    });
  }

  private armSourceIdleTimer(sessionId: string): void {
    const source = this.sources.get(sessionId);
    if (!source || source.idleTimer || source.stream.consumerCount() > 0) {
      return;
    }
    source.idleTimer = setTimeout(() => {
      source.idleTimer = null;
      if (
        this.sources.get(sessionId) === source &&
        source.stream.consumerCount() === 0
      ) {
        this.closeSource(sessionId, 1000, "Display source idle timeout");
      }
    }, SOURCE_IDLE_GRACE_MS);
    source.idleTimer.unref?.();
  }

  private cancelSourceIdleTimer(sessionId: string): void {
    const source = this.sources.get(sessionId);
    if (!source?.idleTimer) {
      return;
    }
    clearTimeout(source.idleTimer);
    source.idleTimer = null;
  }

  private closeSource(sessionId: string, code: number, reason: string): void {
    const source = this.sources.get(sessionId);
    if (!source) {
      return;
    }
    this.sources.delete(sessionId);
    this.controlSockets.delete(sessionId);
    this.controlUnavailableSessions.delete(sessionId);
    this.queuedControlMessages.discard(sessionId);
    if (source.idleTimer) {
      clearTimeout(source.idleTimer);
    }
    source.idleTimer = null;
    this.clearVideoReset(source);
    source.stream.close(code, reason);
  }

  private clearVideoReset(source: ActiveScrcpySource): void {
    if (source.resetTimer) {
      clearTimeout(source.resetTimer);
    }
    source.resetWatchdog.clear();
    source.stream.setVideoReset();
    source.resetTimer = null;
    source.resetPending = false;
  }

  private scheduleVideoReset(
    sessionId: string,
    source: ActiveScrcpySource,
  ): void {
    if (
      !source.resetPending ||
      source.resetTimer ||
      source.resetWatchdog.pending ||
      this.sources.get(sessionId) !== source
    ) {
      return;
    }
    const active = this.controlSockets.get(sessionId);
    if (
      !active?.captureReady ||
      active.resetDispatchPending ||
      active.socket.destroyed ||
      !active.socket.writable
    ) {
      return;
    }
    const waitMs = Math.max(
      0,
      source.lastResetAt + VIDEO_RESET_MIN_INTERVAL_MS - Date.now(),
    );
    if (waitMs > 0) {
      source.resetTimer = setTimeout(() => {
        source.resetTimer = null;
        this.scheduleVideoReset(sessionId, source);
      }, waitMs);
      source.resetTimer.unref?.();
      return;
    }

    source.resetPending = false;
    active.resetDispatchPending = true;
    const reason = source.resetReason;
    const ownsCapture = () =>
      this.sources.get(sessionId) === source &&
      this.controlSockets.get(sessionId) === active &&
      !active.socket.destroyed;
    void this.writeControlPayloads(
      active,
      [Buffer.from([SCRCPY_CONTROL_RESET_VIDEO])],
      undefined,
      false,
      () => {
        // Video can arrive before the transport reports write completion.
        if (ownsCapture()) source.resetWatchdog.beginDispatch();
      },
    ).then(
      () => {
        if (ownsCapture()) {
          this.watchVideoReset(sessionId, source, active, reason);
        }
        active.resetDispatchPending = false;
      },
      (error) => {
        active.resetDispatchPending = false;
        if (ownsCapture()) source.resetWatchdog.clear();
        this.logger.debug(
          `[scrcpy:${active.udid}:${sessionId}] video reset write failed: ${this.errorMessage(error)}`,
        );
      },
    );
  }

  private watchVideoReset(
    sessionId: string,
    source: ActiveScrcpySource,
    active: ActiveControlSocket,
    reason: string,
  ): void {
    source.lastResetAt = Date.now();
    source.resetStartedAt = performance.now();
    source.resetCount += 1;
    source.resetGeneration += 1;
    const generation = source.resetGeneration;
    this.logger.debug(
      `[scrcpy:${active.udid}:${sessionId}] requested encoder reset resetGeneration=${generation} sourceAttemptId=${source.stream.sourceAttemptId} codecGeneration=${source.stream.videoCodecGeneration} reason=${reason}`,
    );
    source.stream.sendStatus({
      type: "video-reset",
      sourceAttemptId: source.stream.sourceAttemptId,
      codecGeneration: source.stream.videoCodecGeneration,
      generation,
      reason,
      count: source.resetCount,
    });
    const completed = source.resetWatchdog.confirmDispatch(() => {
      source.stream.setVideoReset();
      if (
        this.sources.get(sessionId) !== source ||
        this.controlSockets.get(sessionId) !== active ||
        active.socket.destroyed
      ) {
        return;
      }
      this.logger.warn(
        `[scrcpy:${active.udid}:${sessionId}] encoder reset resetGeneration=${generation} sourceAttemptId=${source.stream.sourceAttemptId} codecGeneration=${source.stream.videoCodecGeneration} did not produce configuration followed by an IDR; restarting scrcpy attempt`,
      );
      this.runInBackground(
        active.stopAttempt(
          "encoder reset did not produce configuration and IDR",
        ),
        `[scrcpy:${active.udid}:${sessionId}] encoder reset watchdog restart`,
      );
    });
    const deadlineMs = source.resetWatchdog.deadlineMs;
    if (deadlineMs !== undefined)
      source.stream.setVideoReset({ generation, deadlineMs });
    if (completed) this.finishVideoReset(source);
  }

  private observeVideoReset(
    source: ActiveScrcpySource,
    packet: ScrcpyPacket,
  ): void {
    if (!source.resetWatchdog.observe(packet)) return;
    this.finishVideoReset(source);
  }

  private finishVideoReset(source: ActiveScrcpySource): void {
    source.stream.setVideoReset();
    const elapsedMs = Math.round(performance.now() - source.resetStartedAt);
    this.logger.debug(
      `[scrcpy] encoder reset completed resetGeneration=${source.resetGeneration} sourceAttemptId=${source.stream.sourceAttemptId} codecGeneration=${source.stream.videoCodecGeneration} elapsedMs=${elapsedMs}`,
    );
    source.stream.sendStatus({
      type: "video-reset-complete",
      sourceAttemptId: source.stream.sourceAttemptId,
      codecGeneration: source.stream.videoCodecGeneration,
      elapsedMs,
      generation: source.resetGeneration,
      count: source.resetCount,
    });
  }

  private shellQuote(value: string) {
    return `'${value.replace(/'/g, `'\\''`)}'`;
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}
