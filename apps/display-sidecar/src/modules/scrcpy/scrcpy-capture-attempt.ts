import type { AdbService } from "../adb/adb.service";
import { isolate } from "../shared/fault-isolation";
import type { SidecarConfigService } from "../shared/sidecar-config.service";
import type { DirectAdbConnection } from "./direct-adb-connection";
import {
  startScrcpyAudioEncoder,
  type ScrcpyAudioEncoder,
} from "./scrcpy-audio-encoder";
import {
  errorMessage,
  type ActiveControlSocket,
  type ActiveScrcpySource,
  type ScrcpyAttemptHost,
  type ScrcpyServerLaunch,
} from "./scrcpy-attempt-host";
import { audioConfigurationFailureReason } from "./scrcpy-compatibility";
import { scrcpyControlEnabled } from "./scrcpy-server-launcher";
import { forwardDeviceControlMessages } from "./scrcpy-device-messages";
import {
  SCRCPY_CODEC_H264,
  SCRCPY_CODEC_OPUS,
  ScrcpyPacketParser,
  type ScrcpyPacket,
} from "./scrcpy-packet-parser";
import type { ReverseSocketAcceptor } from "./scrcpy-reverse-socket-acceptor";
import { scrcpyServerJar } from "./scrcpy-server-jar";
import { ScrcpyStreamLiveness } from "./scrcpy-stream-liveness";
import { ScrcpyVideoPacketStats } from "./scrcpy-video-packet-stats";
import type {
  ForwardedVideoSocket,
  ScrcpyAttemptResult,
  ScrcpyAudioPacket,
  ScrcpyMediaSink,
  ScrcpySocket,
  ScrcpyStreamOptions,
  ScrcpyTunnelMode,
} from "./scrcpy.types";

const STREAM_HEARTBEAT_INTERVAL_MS = 5_000;
const REVERSE_SOCKET_ACCEPT_TIMEOUT_MS = 5_000;
const AUXILIARY_SOCKET_CONNECT_TIMEOUT_MS = 2_000;

function audioStreamLabel(options: ScrcpyStreamOptions) {
  if (!options.audio) return "";
  return options.audioCodec === "raw"
    ? " + raw audio (sidecar Opus)"
    : " + opus";
}

/**
 * One scrcpy capture over one tunnel: uploads the server, opens the tunnel,
 * launches the server, acquires the video, audio and control sockets, and
 * relays media until the attempt ends.
 *
 * The acquisition and release order is protected; see "Protected scrcpy
 * lifecycle" in the display sidecar README. `release` undoes the device-side
 * resources in reverse order of acquisition (server, tunnel, acceptor, jar)
 * after closing the stream resources, and runs at most once.
 */
export class ScrcpyCaptureAttempt {
  private readonly adb: AdbService;
  private readonly config: SidecarConfigService;
  private readonly sessionId: string;
  private readonly sink: ScrcpyMediaSink;
  private readonly udid: string;
  private readonly scid: string;
  private readonly socketName: string;
  private readonly localSocket: string;
  private readonly logPrefix: string;
  private readonly startedAt: number;
  private readonly videoStats = new ScrcpyVideoPacketStats();
  private readonly source: ActiveScrcpySource | undefined;
  private actualEncoder: string;
  // scrcpy unlinks its own classpath. Concurrent captures need separate files.
  private serverJar = "";

  // Device-side resources, in acquisition order.
  private serverPushStarted = false;
  private reverseAcceptor: ReverseSocketAcceptor | null = null;
  private localPort = 0;
  private reverseActive = false;
  private forwardActive = false;
  private serverLaunch: ScrcpyServerLaunch | null = null;
  private directConnection: DirectAdbConnection | null = null;

  // Stream resources, in acquisition order.
  private streamSocket: ScrcpySocket | null = null;
  private audioSocket: ScrcpySocket | null = null;
  private controlSocket: ScrcpySocket | null = null;
  private activeControl: ActiveControlSocket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private liveness: ScrcpyStreamLiveness | null = null;
  private audioEncoder: ScrcpyAudioEncoder | null = null;

  private bytesForwarded = 0;
  private released = false;
  private resolveAttempt: ((result: ScrcpyAttemptResult) => void) | null = null;
  private launcherFailure: Error | null = null;

  /** Ends the attempt. Registered as the attempt's stop function. */
  readonly stop = (reason = "display stream stopped") => this.release(reason);

  constructor(
    private readonly host: ScrcpyAttemptHost,
    private readonly options: ScrcpyStreamOptions,
    private readonly registerStop: (stop: () => Promise<void>) => void,
    private readonly tunnelMode: ScrcpyTunnelMode,
  ) {
    this.adb = host.adb;
    this.config = host.config;
    this.sessionId = options.sessionId;
    this.sink = options.sink;
    this.udid = options.udid;
    this.scid = host.launcher.createScid();
    this.socketName = `scrcpy_${this.scid}`;
    this.localSocket = `localabstract:${this.socketName}`;
    this.logPrefix = `scrcpy:${this.udid}:${this.scid}`;
    this.startedAt = Date.now();
    this.actualEncoder =
      this.config.scrcpyVideoEncoder ?? "scrcpy-android-mediacodec";
    const activeSource = host.sources.get(this.sessionId);
    this.source = activeSource?.stream === this.sink ? activeSource : undefined;
  }

  async run(): Promise<ScrcpyAttemptResult> {
    const { adb, config, options, tunnelMode, udid } = this;
    this.serverJar = scrcpyServerJar(
      udid,
      config.externalAdbEnabled ? config.sharedSecret : undefined,
    );
    this.source?.stream.setActualEncoder(this.actualEncoder);

    try {
      this.assertOwnsSource();
      this.host.controls.clearUnavailable(this.sessionId);
      await adb.ensureConnected(udid);
      this.assertOwnsSource();
      this.serverPushStarted = true;
      await adb.pushFile(udid, config.scrcpyServerPath, this.serverJar);
      this.assertOwnsSource();
      if (tunnelMode === "reverse") {
        this.reverseAcceptor =
          await this.host.sockets.createReverseSocketAcceptor();
        this.localPort = this.reverseAcceptor.port;
        await adb.reverse(udid, this.localSocket, `tcp:${this.localPort}`);
        this.reverseActive = true;
      } else if (tunnelMode === "forward") {
        this.localPort = await adb.forwardToAvailablePort(
          udid,
          this.localSocket,
        );
        this.forwardActive = true;
      }

      this.assertOwnsSource();
      const launch = this.launchServer();
      if (tunnelMode === "direct") {
        this.directConnection =
          await this.host.sockets.connectToDirectAdbConnection(
            udid,
            this.logPrefix,
          );
      }

      // Sockets are acquired in scrcpy's order: video, then audio, then control.
      let connectedVideo: ForwardedVideoSocket;
      if (tunnelMode === "reverse") {
        connectedVideo = {
          socket: await this.reverseAcceptor!.acceptSocket(
            REVERSE_SOCKET_ACCEPT_TIMEOUT_MS,
          ),
          initialPayload: Buffer.alloc(0),
        };
      } else if (tunnelMode === "direct") {
        connectedVideo = await this.host.sockets.connectToDirectAdbVideoSocket(
          this.directConnection!,
          this.socketName,
          () => this.launcherFailure,
        );
      } else {
        connectedVideo = await this.host.sockets.connectToForwardedSocket(
          this.localPort,
          {
            handshake: true,
            shouldAbort: () => this.launcherFailure,
          },
        );
      }
      const videoSocket = connectedVideo.socket;
      this.streamSocket = videoSocket;
      if (options.audio) {
        this.audioSocket = await this.connectOptionalSocket("audio", () =>
          this.openAuxiliarySocket("audio"),
        );
      }
      const controlRequested = scrcpyControlEnabled(this.config, options);
      if (controlRequested) {
        this.controlSocket = await this.connectOptionalSocket("control", () =>
          this.openAuxiliarySocket("control"),
        );
      }
      this.adoptControlSocket(controlRequested);

      await this.removeTunnels(" after connect");
      await this.reverseAcceptor?.stopAccepting();
      this.assertOwnsSource();
      if (videoSocket.destroyed) {
        throw new Error("scrcpy video socket closed during startup.");
      }

      this.publishControl();
      this.sendReady();
      this.startHeartbeat();

      this.host.logger.log(
        `[${this.logPrefix}] streaming ${options.codec}${audioStreamLabel(options)} via ${tunnelMode} tunnel at maxSize=${options.maxSize}, maxFps=${options.maxFps}, bitrate=${options.bitrate}`,
      );

      return await new Promise<ScrcpyAttemptResult>((resolve) =>
        this.relay(resolve, launch, connectedVideo),
      );
    } catch (error) {
      await this.release(errorMessage(error));
      throw error;
    }
  }

  private ownsSource() {
    return (
      this.source !== undefined &&
      this.host.sources.get(this.sessionId) === this.source
    );
  }

  private assertOwnsSource() {
    if (!this.ownsSource()) throw new Error("Display source was replaced.");
  }

  private markControlUnavailable() {
    this.host.controls.markUnavailable(this.sessionId);
  }

  private background(operation: Promise<unknown>, label: string) {
    this.host.runInBackground(operation, `[${this.logPrefix}] ${label}`);
  }

  private launchServer() {
    const launch = this.host.launcher.startServer(
      this.options,
      this.scid,
      this.socketName,
      this.tunnelMode,
      this.serverJar,
    );
    this.serverLaunch = launch;
    // Without a listener a failed spawn (EAGAIN, EMFILE, ENOMEM) throws out of the event loop.
    launch.process.on("error", (error) => {
      const reason = `display server launcher failed: ${error.message}`;
      this.launcherFailure ??= new Error(reason);
      if (this.resolveAttempt && !this.released)
        this.background(this.release(reason), "cleanup");
    });
    this.host.launcher.pipeServerLogs(launch.process, this.logPrefix, (line) =>
      this.observeServerLog(line),
    );
    if (launch.detached) {
      launch.process.once("close", (code, signal) => {
        if (!code) return;
        const reason = `display server launcher exited with code ${code}${signal ? ` signal ${signal}` : ""}`;
        this.launcherFailure = new Error(reason);
        this.background(
          this.host.diagnostics.maybeLogDeviceDiagnostics(
            this.udid,
            this.logPrefix,
            reason,
          ),
          "launcher diagnostics",
        );
        if (this.resolveAttempt && !this.released)
          this.background(this.release(reason), "cleanup");
      });
    }
    return launch;
  }

  private observeServerLog(line: string) {
    const encoder = line.match(/(?:video\s+)?encoder:\s*([^,;]+)/i)?.[1];
    if (!encoder) return;
    this.actualEncoder = encoder.trim().slice(0, 160);
    this.source?.stream.setActualEncoder(this.actualEncoder);
    this.sink.sendStatus({ type: "encoder", name: this.actualEncoder });
  }

  private async openAuxiliarySocket(
    label: "audio" | "control",
  ): Promise<ScrcpySocket> {
    if (this.tunnelMode === "reverse") {
      return this.reverseAcceptor!.acceptSocket(
        REVERSE_SOCKET_ACCEPT_TIMEOUT_MS,
      );
    }
    if (this.tunnelMode === "direct") {
      return this.host.sockets.connectToDirectAdbSocket(
        this.directConnection!,
        this.socketName,
        label,
        AUXILIARY_SOCKET_CONNECT_TIMEOUT_MS,
      );
    }
    const connected = await this.host.sockets.connectToForwardedSocket(
      this.localPort,
      {
        timeoutMs: AUXILIARY_SOCKET_CONNECT_TIMEOUT_MS,
      },
    );
    return connected.socket;
  }

  private async connectOptionalSocket(
    label: string,
    connect: () => Promise<ScrcpySocket>,
  ) {
    try {
      return await connect();
    } catch (error) {
      this.host.logger.debug(
        `[${this.logPrefix}] scrcpy ${label} socket unavailable; continuing without ${label}: ${errorMessage(error)}`,
      );
      return null;
    }
  }

  private adoptControlSocket(controlRequested: boolean) {
    if (controlRequested) {
      if (this.controlSocket) {
        this.controlSocket.setNoDelay(true);
        this.controlSocket.on("data", () => undefined);
      } else if (this.ownsSource()) {
        this.markControlUnavailable();
      }
    } else if (this.config.scrcpyControlChannel && this.ownsSource()) {
      this.markControlUnavailable();
    }
  }

  private async removeTunnel(
    kind: string,
    remove: () => Promise<unknown>,
    stage: string,
  ) {
    try {
      await remove();
    } catch (error) {
      this.host.logger.debug(
        `[${this.logPrefix}] adb ${kind} cleanup skipped${stage}: ${errorMessage(error)}`,
      );
    }
  }

  private async removeTunnels(stage = "") {
    if (this.forwardActive) {
      const port = this.localPort;
      await this.removeTunnel(
        "forward",
        () => this.adb.removeForward(this.udid, port),
        stage,
      );
      this.forwardActive = false;
    }
    if (this.reverseActive) {
      await this.removeTunnel(
        "reverse",
        () => this.adb.removeReverse(this.udid, this.localSocket),
        stage,
      );
      this.reverseActive = false;
    }
  }

  /** Registers the control socket for viewer input and reports a missing audio socket. */
  private publishControl() {
    const { options, sessionId } = this;
    this.activeControl = this.controlSocket
      ? {
          socket: this.controlSocket,
          udid: this.udid,
          stopAttempt: this.stop,
          captureReady: false,
          resetDispatchPending: false,
        }
      : null;
    if (this.activeControl) {
      this.host.controls.set(sessionId, this.activeControl);
      this.host.controls.flush(sessionId);
    }
    if (options.audio && !this.audioSocket) {
      this.host.streamSessions.markAudioDisabled(sessionId);
      this.sink.sendStatus({
        type: "audio-disabled",
        message:
          "The scrcpy audio connection could not be established; continuing with video only.",
      });
    }
    options.onActivity?.();
    this.assertOwnsSource();
  }

  private sendReady() {
    const { options, sessionId } = this;
    const profile = {
      codec: options.codec,
      maxSize: options.maxSize,
      maxFps: options.maxFps,
      bitrate: options.bitrate,
      iFrameInterval: options.iFrameInterval ?? 1,
      audio: options.audio,
      control: scrcpyControlEnabled(this.config, options),
    };
    this.sink.sendStatus({
      type: "ready",
      adapter: "scrcpy-server-v4-rbd1",
      protocolVersion: 1,
      codec: options.codec,
      encoder: this.actualEncoder,
      scrcpyVersion: this.config.scrcpyVersion,
      sessionId,
      udid: this.udid,
      requestedProfile: options.requestedProfile ?? profile,
      effectiveProfile: { ...profile, tunnel: this.tunnelMode },
      sourceAttemptId: this.host.sources.get(sessionId)?.stream.sourceAttemptId,
      encoderResetCount: this.host.sources.get(sessionId)?.resetCount ?? 0,
      downgradeReason:
        options.compatibilityMode === "normal"
          ? null
          : options.compatibilityMode,
    });
  }

  private startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      isolate(`${this.logPrefix} heartbeat`, () => {
        this.options.onActivity?.();
        this.sink.sendStatus({ type: "heartbeat" });
      });
    }, STREAM_HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  /** Starts reading media and watching for the end of the attempt. */
  private relay(
    resolve: (result: ScrcpyAttemptResult) => void,
    launch: ScrcpyServerLaunch,
    connectedVideo: ForwardedVideoSocket,
  ) {
    this.resolveAttempt = resolve;
    this.registerStop(this.stop);
    this.liveness = new ScrcpyStreamLiveness({
      onTimeout: (reason) => this.background(this.release(reason), "cleanup"),
    });
    this.liveness.start();

    const videoSocket = connectedVideo.socket;
    this.readVideo(videoSocket, connectedVideo.initialPayload);
    if (this.audioSocket) {
      this.readAudio(this.audioSocket);
    }
    videoSocket.resume();
    this.readDeviceMessages();
    this.watchSockets(videoSocket);
    if (!launch.detached) {
      this.watchServerExit(launch);
    }
  }

  private readVideo(videoSocket: ScrcpySocket, initialPayload: Buffer) {
    const videoParser = new ScrcpyPacketParser({
      expectedCodec: SCRCPY_CODEC_H264,
      allowSessionPackets: true,
      onPacket: (packet) => this.forwardVideoPacket(packet),
    });
    videoParser.push(initialPayload);
    videoSocket.on("data", (chunk: Buffer) => {
      try {
        videoParser.push(chunk);
      } catch (error) {
        this.background(
          this.release(`invalid video stream: ${errorMessage(error)}`),
          "video parser cleanup",
        );
      }
    });
  }

  private readAudio(audioSocket: ScrcpySocket) {
    const audioParser = new ScrcpyPacketParser({
      expectedCodec: SCRCPY_CODEC_OPUS,
      allowSessionPackets: false,
      onPacket: (packet) => this.forwardAudioPacket(packet),
      onDisabled: () =>
        this.disableAudio("Android audio capture is unavailable"),
    });
    const parseOpus = (chunk: Buffer) => {
      try {
        audioParser.push(chunk);
      } catch (error) {
        this.rejectAudio(error);
      }
    };
    if (this.options.audioCodec === "raw") {
      // One encoder per source: every viewer shares its Opus output.
      const encoder = startScrcpyAudioEncoder({
        path: this.config.audioEncoderPath,
        onData: parseOpus,
        onFailure: (reason) => {
          if (this.audioEncoder !== encoder) return;
          this.audioEncoder = null;
          this.disableAudio(reason);
        },
      });
      this.audioEncoder = encoder;
      audioSocket.on("data", (chunk: Buffer) => encoder.write(chunk));
    } else {
      audioSocket.on("data", parseOpus);
    }
    audioSocket.resume();
  }

  private readDeviceMessages() {
    let controlReadBuffer = Buffer.alloc(0);
    this.controlSocket?.on("data", (chunk: Buffer) => {
      try {
        controlReadBuffer = forwardDeviceControlMessages(
          this.sink,
          this.sessionId,
          controlReadBuffer,
          chunk,
          this.host.logger,
        );
      } catch (error) {
        // Device messages are advisory; drop the partial buffer and keep streaming.
        controlReadBuffer = Buffer.alloc(0);
        this.host.logger.warn(
          `[${this.logPrefix}] dropped device control messages: ${errorMessage(error)}`,
        );
      }
    });
  }

  private watchSockets(videoSocket: ScrcpySocket) {
    videoSocket.once("close", () => {
      this.background(
        this.release("display stream socket closed"),
        "stream socket close cleanup",
      );
    });
    videoSocket.once("error", (error: Error) => {
      this.background(
        this.release(`display stream socket failed: ${error.message}`),
        "stream socket error cleanup",
      );
    });
    this.audioSocket?.once("error", (error: Error) => {
      this.host.logger.debug(
        `[${this.logPrefix}] audio stream socket failed: ${error.message}`,
      );
    });
    this.controlSocket?.once("close", () =>
      this.onControlLost("socket closed"),
    );
    this.controlSocket?.once("error", (error: Error) =>
      this.onControlLost(`socket failed: ${error.message}`),
    );
  }

  private watchServerExit(launch: ScrcpyServerLaunch) {
    launch.process.once("close", (code, signal) => {
      if (this.released) return;
      const reason = `display server exited with code ${code ?? 0}${signal ? ` signal ${signal}` : ""}`;
      this.background(
        this.host.diagnostics.maybeLogDeviceDiagnostics(
          this.udid,
          this.logPrefix,
          reason,
        ),
        "server exit diagnostics",
      );
      this.background(this.release(reason), "cleanup");
    });
  }

  private forwardVideoPacket(packet: ScrcpyPacket) {
    const { activeControl, logPrefix, sink, source } = this;
    this.options.onActivity?.();
    this.videoStats.record(packet);
    const { configPackets, mediaPackets, keyFrames } = this.videoStats;
    const bytes = packet.data.byteLength;
    if (packet.config && configPackets === 1) {
      this.host.logger.debug(
        `[${logPrefix}] first video config packet received; bytes=${bytes}`,
      );
    }
    // A control socket can open before scrcpy initializes the capture.
    if (
      activeControl &&
      configPackets > 0 &&
      !packet.config &&
      packet.keyFrame &&
      !activeControl.captureReady
    ) {
      activeControl.captureReady = true;
      this.background(
        this.host.controls.applyDisplaySize(this.sessionId),
        "display size",
      );
    }
    if (
      source &&
      activeControl &&
      this.host.controls.get(this.sessionId) === activeControl
    ) {
      this.host.observeVideoReset(source, packet);
    }
    if (!packet.config) {
      if (mediaPackets === 1) {
        this.host.logger.debug(
          `[${logPrefix}] first video media packet received; keyFrame=${packet.keyFrame}; bytes=${bytes}`,
        );
      }
      if (packet.keyFrame && keyFrames === 1) {
        this.host.logger.debug(
          `[${logPrefix}] first video keyframe received; bytes=${bytes}; configPrepended=false`,
        );
      }
      this.liveness?.recordVideoPacket(packet);
    }
    if (!bytes || !sink.isOpen()) return;
    this.bytesForwarded += bytes;
    sink.writeVideo(packet, (error?: Error) => {
      if (error) {
        this.background(
          this.release(`display video send failed: ${error.message}`),
          "video sink cleanup",
        );
      }
    });
  }

  private disableAudio(reason: string) {
    if (!this.audioSocket) return;
    this.host.streamSessions.markAudioDisabled(this.sessionId);
    this.host.logger.debug(
      `[${this.logPrefix}] ${reason}; continuing video only`,
    );
    this.sink.sendStatus({ type: "audio-disabled", message: reason });
    this.audioSocket.destroy();
    this.audioSocket = null;
    this.audioEncoder?.close();
    this.audioEncoder = null;
  }

  private rejectAudio(error: unknown) {
    const reason = `invalid audio stream: ${errorMessage(error)}`;
    if (
      reason === audioConfigurationFailureReason &&
      this.options.audioCodec !== "raw" &&
      this.host.rawAudioAvailable()
    ) {
      // scrcpy ends the whole server when its audio encoder fails, so the
      // fallback is a restart. Record it first: a racing socket close may
      // win the cleanup reason.
      this.host.streamSessions.useRawAudio(this.sessionId);
      this.host.logger.log(
        `[${this.logPrefix}] Android rejected Opus audio; restarting with raw audio encoded by the sidecar`,
      );
      this.background(this.release(reason), "audio codec fallback cleanup");
      return;
    }
    this.disableAudio(reason);
  }

  private forwardAudioPacket(packet: ScrcpyAudioPacket) {
    this.options.onActivity?.();
    if (!this.sink.isOpen() || !this.audioSocket) return;
    this.bytesForwarded += packet.data.byteLength;
    this.sink.writeAudio(packet, (error?: Error) => {
      if (error)
        this.disableAudio(`display audio send failed: ${error.message}`);
    });
  }

  private onControlLost(detail: string) {
    if (this.released || !this.ownsSource()) return;
    this.host.controls.delete(this.sessionId);
    if (this.source) this.host.clearVideoReset(this.source);
    this.markControlUnavailable();
    this.host.logger.debug(
      `[${this.logPrefix}] display control ${detail}; continuing video with ADB control fallback`,
    );
  }

  /**
   * Releases everything the attempt acquired, once. Stream resources close
   * first, then the device-side resources in reverse order of acquisition.
   * The order is protected: see the display sidecar README.
   */
  private async release(reason = "display stream stopped") {
    if (this.released) return;
    this.released = true;
    const { sink, source, udid, logPrefix } = this;
    source?.stream.invalidateVideoBootstrap();
    if (source) this.host.clearVideoReset(source);

    this.host.logger.debug(
      `[${logPrefix}] closing scrcpy attempt: ${reason}; bytes=${this.bytesForwarded}; mediaPackets=${this.videoStats.mediaPackets}; keyframes=${this.videoStats.keyFrames}; configPackets=${this.videoStats.configPackets}; durationMs=${Date.now() - this.startedAt}; sinkOpen=${sink.isOpen()}; queues=${JSON.stringify(sink.snapshot())}`,
    );
    if (this.host.diagnostics.shouldCollectDeviceDiagnostics(reason)) {
      this.background(
        this.host.diagnostics.maybeLogDeviceDiagnostics(
          udid,
          logPrefix,
          reason,
        ),
        "device diagnostics",
      );
    }

    this.streamSocket?.destroy();
    this.audioSocket?.destroy();
    this.audioEncoder?.close();
    this.audioEncoder = null;
    this.controlSocket?.destroy();
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.liveness?.stop();
    this.liveness = null;
    this.directConnection?.destroy();
    if (this.ownsSource()) {
      this.host.controls.delete(this.sessionId);
      this.host.controls.clearUnavailable(this.sessionId);
    }
    this.serverLaunch?.process.kill("SIGTERM");
    if (this.serverLaunch?.detached) {
      this.background(
        this.host.launcher.stopDetachedServer(udid, this.scid, logPrefix),
        "detached server cleanup",
      );
    }
    await this.removeTunnels();
    await this.reverseAcceptor?.close();
    if (this.serverPushStarted) {
      // Also remove partial uploads and jars whose server never started.
      await this.adb
        .shell(udid, ["rm", "-f", this.serverJar], 3_000)
        .catch(() => {
          this.host.logger.warn(
            `[${logPrefix}] Could not confirm removal of temporary scrcpy server ${this.serverJar}`,
          );
        });
    }
    this.resolveAttempt?.({
      reason,
      durationMs: Date.now() - this.startedAt,
      bytesForwarded: this.bytesForwarded,
    });
  }
}
