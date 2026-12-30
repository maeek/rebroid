import { Injectable, Logger, OnModuleDestroy, Optional } from "@nestjs/common";
import { AdbService } from "../adb/adb.service";
import { type ViewerCommand } from "@rebroid/core/android/viewer-control";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { ScrcpyControlCodec } from "./scrcpy-control-codec";
import { ScrcpyLivePointers } from "./scrcpy-live-pointers";
import { isAudioEncoderInstalled } from "./scrcpy-audio-encoder";
import type {
  ActiveControlSocket,
  ActiveScrcpySource,
  ScrcpyAttemptHost,
} from "./scrcpy-attempt-host";
import { ScrcpyCaptureAttempt } from "./scrcpy-capture-attempt";
import { ScrcpyControlRegistry } from "./scrcpy-control-registry";
import { ScrcpyDeviceDiagnostics } from "./scrcpy-device-diagnostics";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import {
  isRetiredScrcpyJar,
  listExternalScrcpyJars,
} from "./scrcpy-server-jar";
import { ScrcpyServerLauncher } from "./scrcpy-server-launcher";
import { ScrcpySocketConnector } from "./scrcpy-socket-connector";
import { ScrcpyStreamSessionRegistry } from "./scrcpy-stream-session-registry";
import { ScrcpySourceRun } from "./scrcpy-source-run";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import { ScrcpyVideoResetWatchdog } from "./scrcpy-video-reset-watchdog";
import { closeReason, settleInBackground } from "../shared/fault-isolation";
import type {
  ScrcpyAttemptResult,
  ScrcpyStreamAttachment,
  ScrcpyStreamOptions,
  ScrcpyTunnelMode,
} from "./scrcpy.types";
import type {
  KeyboardControlPayload,
  ScrollControlPayload,
  TouchControlPayload,
} from "../shared/display-control.types";

const MINIMUM_SCRCPY_SERVER_MAJOR = 4;
const SOURCE_IDLE_GRACE_MS = 30_000;
const PROFILE_CHANGE_GRACE_MS = 1_000;
const PROFILE_CHANGE_POLL_MS = 50;
/** Longer than a viewer's pause between reconnects, so a short drop changes nothing. */
const ABANDONED_PROFILE_GRACE_MS = 5_000;
const VIDEO_RESET_MIN_INTERVAL_MS = 1_000;
const SCRCPY_CONTROL_RESET_VIDEO = 17;

@Injectable()
export class ScrcpyService implements OnModuleDestroy {
  private readonly logger = new Logger(ScrcpyService.name);
  private readonly controlCodec = new ScrcpyControlCodec();
  private readonly streamSessions = new ScrcpyStreamSessionRegistry();
  private readonly sources = new Map<string, ActiveScrcpySource>();

  private audioEncoderInstalled: boolean | undefined;

  /**
   * Shared by every source run and capture attempt. Source-level operations
   * are bound late, so each call reaches the service's current method.
   */
  private readonly host: ScrcpyAttemptHost;

  constructor(
    private readonly adb: AdbService,
    private readonly config: SidecarConfigService,
    @Optional()
    private readonly launcher: ScrcpyServerLauncher = new ScrcpyServerLauncher(
      adb,
      config,
    ),
    @Optional()
    private readonly sockets: ScrcpySocketConnector = new ScrcpySocketConnector(),
    @Optional()
    private readonly diagnostics: ScrcpyDeviceDiagnostics = new ScrcpyDeviceDiagnostics(
      adb,
      config,
    ),
    @Optional()
    private readonly controls: ScrcpyControlRegistry = new ScrcpyControlRegistry(),
  ) {
    this.host = {
      adb,
      config,
      logger: this.logger,
      sources: this.sources,
      controls,
      streamSessions: this.streamSessions,
      launcher: this.launcher,
      sockets: this.sockets,
      diagnostics,
      streamRawVideoAttempt: (options, registerStop) =>
        this.streamRawVideoAttempt(options, registerStop),
      closeSource: (sessionId, code, reason) =>
        this.closeSource(sessionId, code, reason),
      delay: (ms) => this.delay(ms),
      rawAudioAvailable: () => this.rawAudioAvailable(),
      runInBackground: (operation, description) =>
        this.runInBackground(operation, description),
      clearVideoReset: (source) => this.clearVideoReset(source),
      observeVideoReset: (source, packet) =>
        this.observeVideoReset(source, packet),
    };
  }

  /**
   * A viewer that reloads with new settings can arrive before its old
   * connection closed. Gives the old one a moment to leave, so the source
   * restarts with the new settings instead of keeping the old ones.
   */
  async awaitProfileChange(
    options: Omit<ScrcpyStreamOptions, "sink">,
  ): Promise<void> {
    const deadline = Date.now() + PROFILE_CHANGE_GRACE_MS;
    while (Date.now() < deadline) {
      const source = this.sources.get(options.sessionId);
      if (
        !source ||
        !this.wantsOtherProfile(options, source) ||
        source.stream.consumerCount() === 0
      )
        return;
      await this.delay(PROFILE_CHANGE_POLL_MS);
    }
  }

  /**
   * Joins the session's running stream or starts it. A session has one
   * display and one encoder, so a viewer with other settings joins the
   * stream as it runs while someone is watching it.
   */
  attachStream(
    options: ScrcpyStreamOptions,
    mode: "bootstrap" | "media" = "media",
  ): ScrcpyStreamAttachment {
    this.assertCompatibleScrcpyServerVersion();
    const profileKey = this.streamProfileKey(options);
    let source = this.sources.get(options.sessionId);
    if (
      source &&
      source.profileKey !== profileKey &&
      source.stream.consumerCount() === 0
    ) {
      if (source.prewarmed) {
        this.logger.debug(
          `[scrcpy:${options.udid}:${options.sessionId}] pre-warmed capture replaced: the viewer asked for different settings`,
        );
      }
      this.closeSource(
        options.sessionId,
        1012,
        "Display encoder profile changed",
      );
      source = undefined;
    }

    source ??= this.openSource(options, profileKey);
    if (source.prewarmed) {
      source.prewarmed = false;
      this.logger.debug(
        `[scrcpy:${options.udid}:${options.sessionId}] viewer joined pre-warmed capture`,
      );
    }

    const { stream, compatibility, profile } = source;
    const attachment = stream.attach(options.sink, { mode });
    const shared = this.wantsOtherProfile(options, source);
    if (!shared) this.keepProfile(options, source, attachment);
    return {
      ...attachment,
      ...(shared && {
        sharedProfile: {
          bitrate: profile.bitrate,
          audio: profile.audio && options.audio,
        },
      }),
      awaitVideoBootstrap: async (timeoutMs) => {
        await compatibility;
        if (!stream.isOpen() || !options.sink.isOpen()) {
          throw new Error("scrcpy source closed before video bootstrap");
        }
        const bootstrap = await attachment.awaitVideoBootstrap(timeoutMs);
        return {
          ...bootstrap,
          attachMedia: (sink) => {
            const media = bootstrap.attachMedia(sink);
            if (media && !shared) this.keepProfile(options, source, media);
            return media;
          },
        };
      },
    };
  }

  /** Whether the running stream differs from what the viewer would notice. */
  private wantsOtherProfile(
    { bitrate, audio }: Omit<ScrcpyStreamOptions, "sink">,
    { profile }: ActiveScrcpySource,
  ): boolean {
    return profile.bitrate !== bitrate || (audio && !profile.audio);
  }

  /**
   * Counts a viewer that asked for the running settings. When the last one
   * has left, the source closes, and the viewers that remain reconnect and
   * start it with their own settings. This also covers a viewer that reloaded
   * with new settings while its lost old connection still held the source.
   */
  private keepProfile(
    options: ScrcpyStreamOptions,
    source: ActiveScrcpySource,
    attachment: ScrcpyStreamAttachment,
  ): void {
    source.profileViewers += 1;
    clearTimeout(source.profileTimer);
    settleInBackground(
      "Display encoder profile change",
      attachment.closed.then(() => {
        source.profileViewers -= 1;
        // Closing a virtual display moves its apps to the main screen.
        if (source.profileViewers > 0 || options.newDisplay) return;
        source.profileTimer = setTimeout(
          () => this.releaseProfile(options.sessionId, source),
          ABANDONED_PROFILE_GRACE_MS,
        );
        source.profileTimer.unref();
      }),
    );
  }

  private releaseProfile(sessionId: string, source: ActiveScrcpySource): void {
    if (
      this.sources.get(sessionId) === source &&
      source.stream.consumerCount() > 0
    )
      this.closeSource(sessionId, 1012, "Display encoder profile changed");
  }

  /**
   * Starts a session's capture before its viewer connects, so the viewer's
   * first attachment finds a cached key frame instead of waiting for the
   * device to start its encoder. Nothing consumes the media until then. The
   * idle grace closes the source if no viewer attaches, and a viewer that
   * asks for another profile replaces it. Returns whether a source started.
   */
  prewarmStream(options: Omit<ScrcpyStreamOptions, "sink">): boolean {
    this.assertCompatibleScrcpyServerVersion();
    if (this.sources.has(options.sessionId)) return false;
    this.openSource(options, this.streamProfileKey(options), true);
    this.armSourceIdleTimer(options.sessionId);
    this.logger.debug(
      `[scrcpy:${options.udid}:${options.sessionId}] pre-warming display source`,
    );
    return true;
  }

  /** Registers a new shared source for the session and starts its run. */
  private openSource(
    options: Omit<ScrcpyStreamOptions, "sink">,
    profileKey: string,
    prewarmed = false,
  ): ActiveScrcpySource {
    const stream = new ScrcpySourceStream(
      () => this.armSourceIdleTimer(options.sessionId),
      () => this.cancelSourceIdleTimer(options.sessionId),
      (reason) => this.requestVideoReset(options.sessionId, reason),
    );
    const source: ActiveScrcpySource = {
      profileKey,
      profile: { bitrate: options.bitrate, audio: options.audio },
      profileViewers: 0,
      ...(prewarmed && { prewarmed }),
      stream,
      compatibility: this.diagnostics.collectCompatibilityProbe(
        options.udid,
        `scrcpy:${options.udid}:${options.sessionId}`,
        { quick: true },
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
    this.superviseSource(
      options,
      source,
      this.runSource(sourceOptions, source),
    );
    return source;
  }

  /** Closes the source when its run ends, unless it was already replaced. */
  private superviseSource(
    options: Omit<ScrcpyStreamOptions, "sink">,
    source: ActiveScrcpySource,
    run: Promise<void>,
  ) {
    void run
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

  private runSource(
    options: ScrcpyStreamOptions,
    source: ActiveScrcpySource,
  ): Promise<void> {
    return new ScrcpySourceRun(this.host, options, source).run();
  }

  /** Resizes the virtual display of a session without restarting its stream. */
  resizeDisplay(sessionId: string, size: { width: number; height: number }) {
    return this.controls.resizeDisplay(
      sessionId,
      this.controlCodec.resizeDisplayPayload(size),
    );
  }

  closeSession(sessionId: string) {
    this.controls.forgetDisplaySize(sessionId);
    this.closeSource(sessionId, 4404, "Display session not found.");
    this.streamSessions.closeSession(sessionId);
  }

  requestVideoReset(sessionId: string, reason: string): boolean {
    const source = this.sources.get(sessionId);
    const active = this.controls.get(sessionId);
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
      const retired = stdout
        .split(/\r?\n/)
        .filter((path) => isRetiredScrcpyJar(path, secret, isAttached));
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
    return this.streamRawVideoAttemptWithTunnel(
      options,
      registerStop,
      "forward",
    );
  }

  private streamRawVideoAttemptWithTunnel(
    options: ScrcpyStreamOptions,
    registerStop: (stop: () => Promise<void>) => void,
    tunnelMode: ScrcpyTunnelMode,
  ): Promise<ScrcpyAttemptResult> {
    return new ScrcpyCaptureAttempt(
      this.host,
      options,
      registerStop,
      tunnelMode,
    ).run();
  }

  hasActiveControl(sessionId: string) {
    return this.controls.isWritable(sessionId);
  }

  shouldWaitForStreamControl(sessionId: string) {
    return (
      this.config.scrcpyControlChannel &&
      this.sources.has(sessionId) &&
      !this.controls.isUnavailable(sessionId)
    );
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
    const active = this.controls.get(sessionId);
    if (!active || !active.captureReady) return false;
    if (!active.pointers) {
      const pointers = new ScrcpyLivePointers(
        (pointer, release) => {
          if (this.controls.get(sessionId) !== active) return false;
          const payloads = this.controlCodec.touchEventPayloads(pointer);
          return payloads
            ? this.controls.writePayloads(active, payloads, undefined, release)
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
    return this.writeControlMessages(
      sessionId,
      [Buffer.from([8, copySelection ? 1 : 0])],
      false,
    );
  }

  private delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private runInBackground(
    operation: Promise<unknown> | undefined,
    description: string,
  ) {
    if (!operation) return;
    operation.catch((error: unknown) => {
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

  private writeControlMessages(
    sessionId: string,
    payloads: Buffer[],
    queueOnReconnect = true,
    isPointerRelease = false,
  ) {
    return this.controls.write(
      sessionId,
      payloads,
      isPointerRelease,
      () => queueOnReconnect && this.shouldWaitForStreamControl(sessionId),
    );
  }

  private streamProfileKey(options: Omit<ScrcpyStreamOptions, "sink">): string {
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
    this.controls.forget(sessionId);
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
    const active = this.controls.get(sessionId);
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
      this.controls.get(sessionId) === active &&
      !active.socket.destroyed;
    void this.controls
      .writePayloads(
        active,
        [Buffer.from([SCRCPY_CONTROL_RESET_VIDEO])],
        undefined,
        false,
        () => {
          // Video can arrive before the transport reports write completion.
          if (ownsCapture()) source.resetWatchdog.beginDispatch();
        },
      )
      .then(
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
        this.controls.get(sessionId) !== active ||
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

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}
