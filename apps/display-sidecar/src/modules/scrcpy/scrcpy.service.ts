import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from "@nestjs/common";
import { Socket } from "node:net";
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
import { isAudioEncoderInstalled } from "./scrcpy-audio-encoder";
import {
  SCRCPY_LOCALHOST as LOCALHOST,
  SCRCPY_SOCKET_CONNECT_TIMEOUT_MS as SOCKET_CONNECT_TIMEOUT_MS,
  type ActiveControlSocket,
  type ActiveScrcpySource,
  type ScrcpyAttemptHost,
  type ScrcpyServerLaunch,
} from "./scrcpy-attempt-host";
import { ScrcpyCaptureAttempt } from "./scrcpy-capture-attempt";
import { ScrcpyControlDispatchError } from "./scrcpy-control-dispatch-error";
import {
  confirmScrcpyControlWrite,
  SCRCPY_CONTROL_DISPATCH_TIMEOUT_MS,
  ScrcpyControlQueue,
} from "./scrcpy-control-queue";
import {
  compatibilityModeMessage,
  compatibilityProbeServices,
  compatibilityProbeSummary,
  displayDiagnosticPattern,
  latestCompatibilityDiagnostic,
  parseCompatibilityProbe,
  type ScrcpyCompatibilityProbe,
} from "./scrcpy-compatibility";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import { createReverseSocketAcceptor } from "./scrcpy-reverse-socket-acceptor";
import {
  isRetiredScrcpyJar,
  listExternalScrcpyJars,
} from "./scrcpy-server-jar";
import { buildScrcpyServerOptions } from "./scrcpy-server-options";
import { ScrcpyStreamSessionRegistry } from "./scrcpy-stream-session-registry";
import { ScrcpySourceRun } from "./scrcpy-source-run";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { closeReason } from "../shared/fault-isolation";
import {
  ForwardedVideoSocket,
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

const SCRCPY_CONNECT_RETRY_DELAY_MS = 100;
const SCRCPY_LOGCAT_INTERVAL_MS = 10_000;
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

  private runSource(
    options: ScrcpyStreamOptions,
    source: ActiveScrcpySource,
  ): Promise<void> {
    return new ScrcpySourceRun(this.attemptHost(), options, source).run();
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

  private streamRawVideoAttemptWithTunnel(
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
    tunnelMode: ScrcpyTunnelMode,
  ): Promise<ScrcpyAttemptResult> {
    return new ScrcpyCaptureAttempt(
      this.attemptHost(),
      options,
      registerStop,
      tunnelMode,
    ).run();
  }

  /**
   * Exposes the service to its source runs and capture attempts. Operations
   * are bound late, so each call reaches the service's current method.
   */
  private attemptHost(): ScrcpyAttemptHost {
    return {
      adb: this.adb,
      config: this.config,
      logger: this.logger,
      sources: this.sources,
      controlSockets: this.controlSockets,
      controlUnavailableSessions: this.controlUnavailableSessions,
      queuedControlMessages: this.queuedControlMessages,
      streamSessions: this.streamSessions,
      streamRawVideoAttempt: (options, registerStop) =>
        this.streamRawVideoAttempt(options, registerStop),
      collectCompatibilityProbe: (udid, logPrefix) =>
        this.collectCompatibilityProbe(udid, logPrefix),
      sendCompatibilityStatus: (sink, options, details) =>
        this.sendCompatibilityStatus(sink, options, details),
      closeSource: (sessionId, code, reason) =>
        this.closeSource(sessionId, code, reason),
      delay: (ms) => this.delay(ms),
      rawAudioAvailable: () => this.rawAudioAvailable(),
      streamControlEnabled: (options) => this.streamControlEnabled(options),
      runInBackground: (operation, description) =>
        this.runInBackground(operation, description),
      createScid: () => this.createScid(),
      startServer: (options, scid, socketName, tunnelMode, serverClasspath) =>
        this.startServer(
          options,
          scid,
          socketName,
          tunnelMode,
          serverClasspath,
        ),
      pipeServerLogs: (child, logPrefix, onLine) =>
        this.pipeServerLogs(child, logPrefix, onLine),
      stopDetachedServer: (udid, scid, logPrefix) =>
        this.stopDetachedServer(udid, scid, logPrefix),
      maybeLogDeviceDiagnostics: (udid, logPrefix, reason) =>
        this.maybeLogDeviceDiagnostics(udid, logPrefix, reason),
      shouldCollectDeviceDiagnostics: (reason) =>
        this.shouldCollectDeviceDiagnostics(reason),
      createReverseSocketAcceptor: () => this.createReverseSocketAcceptor(),
      connectToDirectAdbConnection: (udid, logPrefix) =>
        this.connectToDirectAdbConnection(udid, logPrefix),
      connectToDirectAdbVideoSocket: (connection, socketName, shouldAbort) =>
        this.connectToDirectAdbVideoSocket(connection, socketName, shouldAbort),
      connectToDirectAdbSocket: (connection, socketName, label, timeoutMs) =>
        this.connectToDirectAdbSocket(connection, socketName, label, timeoutMs),
      connectToForwardedSocket: (port, settings) =>
        this.connectToForwardedSocket(port, settings),
      flushQueuedControlMessages: (sessionId) =>
        this.flushQueuedControlMessages(sessionId),
      clearVideoReset: (source) => this.clearVideoReset(source),
      observeVideoReset: (source, packet) =>
        this.observeVideoReset(source, packet),
    };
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
    return createReverseSocketAcceptor();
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
