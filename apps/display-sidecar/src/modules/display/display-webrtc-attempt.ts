import { randomUUID } from "node:crypto";
import {
  ConflictException,
  HttpException,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ScrcpyBootstrapSink } from "../scrcpy/scrcpy-bootstrap-sink";
import { ScrcpyVideoBootstrapTimeoutError } from "../scrcpy/scrcpy-source-stream";
import { supportsH264PixelRate } from "../scrcpy/scrcpy-h264-profile";
import { createRelayMetricsSampler } from "./display-relay-metrics";
import { QueuedScrcpyMediaSink } from "../scrcpy/scrcpy-media-sink";
import { scrcpyVideoConfigurationChangedCloseCode } from "../scrcpy/scrcpy.types";
import type {
  ScrcpyMediaSink,
  ScrcpyStreamAttachment,
  ScrcpyVideoBootstrap,
  SharedStreamProfile,
} from "../scrcpy/scrcpy.types";
import type { DisplayControlService } from "./display-control.service";
import { displayControlError } from "./display-control-response";
import type { DisplayControlRequest } from "./display.types";
import type {
  WebrtcBridge,
  WebrtcBridgeMessage,
  WebrtcBridgeOffer,
} from "./display-webrtc-bridge";
import { WebrtcCommandQueueFullError } from "./display-webrtc-command-relay";
import { findCompatibleH264Offer } from "./display-webrtc-codec";
import { isolate, settleInBackground } from "../shared/fault-isolation";

const connectTimeoutMs = 15_000;

type WebrtcTerminationReason =
  | Extract<WebrtcBridgeMessage, { type: "viewer-retiring" }>["message"]
  | "access_revoked"
  | "offer_abandoned"
  | "viewer_replaced"
  | "display_session_closed"
  | "sidecar_shutdown"
  | "offer_cancelled"
  | "source_bootstrap_failed"
  | "source_codec_incompatible"
  | "bridge_retirement_timeout"
  | "bridge_start_failed"
  | "bridge_connection_closed"
  | "bridge_input_closed"
  | "bridge_command_queue_full"
  | "signaling_failed"
  | "peer_connect_timeout"
  | "source_codec_changed"
  | "source_attach_failed"
  | "source_profile_changed"
  | "media_keyframe_timeout"
  | "media_consumer_closed";

function mediaTerminationReason(
  code?: number,
  reason?: string,
): WebrtcTerminationReason {
  switch (code) {
    case scrcpyVideoConfigurationChangedCloseCode:
      return "source_codec_changed";
    case 1012:
      return "source_profile_changed";
    case 4404:
      return "display_session_closed";
    case 1001:
      return "sidecar_shutdown";
  }
  if (
    reason &&
    /^RBD1 video PTS advanced for more than \d+ ms without a keyframe$/.test(
      reason,
    )
  ) {
    return "media_keyframe_timeout";
  }
  return "media_consumer_closed";
}

interface WebrtcAttemptOptions {
  sessionId: string;
  sdp: string;
  iceAddresses: string[];
  maxFps: number;
  audio: boolean;
  allowClipboard: boolean;
  iceServers: string[];
  attachSource: (sink: ScrcpyMediaSink) => ScrcpyStreamAttachment;
  waitForPeerRetirement?: () => Promise<boolean> | undefined;
  launchBridge: (
    signal: AbortSignal,
    attemptId: string,
  ) => WebrtcBridge | Promise<WebrtcBridge>;
  executeControl: (
    request: DisplayControlRequest,
    connection: AbortSignal,
  ) => ReturnType<DisplayControlService["execute"]>;
  onFinish: () => void;
}

/** State shared by the steps of one WebRTC negotiation. */
interface WebrtcNegotiation {
  bridge: WebrtcBridge;
  bootstrap: ScrcpyVideoBootstrap;
  sink: QueuedScrcpyMediaSink;
  detachBootstrap: () => void;
  audioDisabled: boolean;
  answerReady: boolean;
  connected: boolean;
  attachment: ScrcpyStreamAttachment | null;
  connectTimer: NodeJS.Timeout | undefined;
}

export class DisplayWebrtcAttempt {
  private readonly logger = new Logger(DisplayWebrtcAttempt.name);
  private readonly controller = new AbortController();
  private readonly controls = new AbortController();
  private readonly attemptId = randomUUID();
  private failureStage: WebrtcTerminationReason = "source_bootstrap_failed";
  private sourceAttemptId?: string;
  private sharedProfile?: SharedStreamProfile;

  constructor(private readonly options: WebrtcAttemptOptions) {}

  async run() {
    const { signal } = this.controller;
    const { sessionId, sdp, maxFps } = this.options;
    let bootstrapAttachment: ScrcpyStreamAttachment | undefined;
    const detachBootstrap = () => {
      signal.removeEventListener("abort", detachBootstrap);
      const attachment = bootstrapAttachment;
      bootstrapAttachment = undefined;
      isolate("WebRTC bootstrap detach", () =>
        attachment?.detach("WebRTC bootstrap finished"),
      );
    };
    signal.addEventListener("abort", detachBootstrap, { once: true });

    try {
      signal.throwIfAborted();
      const retirement = this.options.waitForPeerRetirement?.();
      bootstrapAttachment = this.options.attachSource(
        new ScrcpyBootstrapSink(),
      );
      this.sourceAttemptId = bootstrapAttachment.sourceAttemptId;
      this.sharedProfile = bootstrapAttachment.sharedProfile;
      const [bootstrap] = await awaitAttempt(
        Promise.all([
          bootstrapAttachment.awaitVideoBootstrap(),
          retirement?.then((available) => {
            if (!available) {
              this.failureStage = "bridge_retirement_timeout";
              throw new ServiceUnavailableException({
                statusCode: 503,
                code: "display_peer_retirement_timeout",
                message:
                  "The previous WebRTC peer is still closing. Retry the offer.",
              });
            }
          }),
        ]),
        signal,
      );
      signal.throwIfAborted();
      if (retirement && !bootstrap.isCurrent()) {
        this.failureStage = "source_codec_changed";
        throw new ServiceUnavailableException(
          "The video codec generation changed while waiting for WebRTC peer cleanup.",
        );
      }
      this.failureStage = "source_codec_incompatible";
      this.assertBootstrapHasDimensions(bootstrap);
      const negotiatedProfile = this.negotiateH264Profile(sdp, bootstrap);
      if (
        !supportsH264PixelRate(
          bootstrap.profileLevelId,
          bootstrap.width!,
          bootstrap.height!,
          maxFps,
        )
      ) {
        this.logger.warn(
          `[webrtc:${sessionId}:${this.attemptId}] encoder SPS ${bootstrap.profileLevelId} declares a lower macroblock rate than ${bootstrap.width}x${bootstrap.height}@${maxFps}; continuing because scrcpy max_fps is a variable-frame-rate cap`,
        );
      }
      return await this.negotiate(
        bootstrap,
        detachBootstrap,
        negotiatedProfile,
      );
    } catch (error) {
      const failure = this.offerFailure(error);
      this.stop(failure, this.failureStage);
      throw failure;
    }
  }

  /** Gives the viewer a code when WebRTC itself failed or the video did not start. */
  private offerFailure(error: unknown) {
    let code: string;
    if (error instanceof ScrcpyVideoBootstrapTimeoutError)
      code = "display_video_bootstrap_timeout";
    else if (
      (this.failureStage === "bridge_start_failed" ||
        this.failureStage === "signaling_failed") &&
      error instanceof Error &&
      (!(error instanceof HttpException) || error.getStatus() === 503)
    )
      code = "display_webrtc_bridge_failed";
    else return error;
    return new ServiceUnavailableException({
      statusCode: 503,
      code,
      message: error.message,
    });
  }

  stop(
    reason: unknown = new ConflictException("WebRTC offer was cancelled."),
    code: WebrtcTerminationReason = "offer_cancelled",
  ) {
    if (this.controller.signal.aborted) return;
    const source = this.sourceAttemptId
      ? ` sourceAttemptId=${this.sourceAttemptId}`
      : "";
    this.logger.debug(
      `[webrtc:${this.options.sessionId}:${this.attemptId}] attempt ended reason=${code}${source}`,
    );
    isolate("WebRTC attempt finish", () => this.options.onFinish());
    this.controls.abort(reason);
    this.controller.abort(reason);
  }

  private async negotiate(
    bootstrap: ScrcpyVideoBootstrap,
    detachBootstrap: () => void,
    negotiatedProfile: string,
  ) {
    const { signal } = this.controller;
    const { iceServers } = this.options;
    signal.throwIfAborted();
    this.failureStage = "bridge_start_failed";
    const bridge = await this.options.launchBridge(signal, this.attemptId);
    this.failureStage = "signaling_failed";
    if (signal.aborted) {
      bridge.close();
      signal.throwIfAborted();
    }
    // Everything from here to the offer runs synchronously, so an abort
    // always finds the relay's cleanup listener registered.
    const negotiation = this.createNegotiation(
      bridge,
      bootstrap,
      detachBootstrap,
    );
    const answer = await this.exchangeOffer(negotiation, negotiatedProfile);
    signal.throwIfAborted();

    if (!bootstrap.isCurrent()) {
      this.failureStage = "source_codec_changed";
      throw new ServiceUnavailableException(
        "The video codec generation changed during WebRTC negotiation.",
      );
    }
    this.awaitPeerConnection(negotiation);
    signal.throwIfAborted();

    return {
      transport: "webrtc" as const,
      codec: "h264" as const,
      sdp: answer,
      iceServers,
      profileLevelId: bootstrap.profileLevelId,
      consumerAttemptId: this.attemptId,
    };
  }

  /** Creates the media sink and registers the relay's cleanup on abort and bridge close. */
  private createNegotiation(
    bridge: WebrtcBridge,
    bootstrap: ScrcpyVideoBootstrap,
    detachBootstrap: () => void,
  ) {
    const { signal } = this.controller;
    // The sink's callbacks read the negotiation, so it is assigned just below.
    const negotiation = {
      bridge,
      bootstrap,
      detachBootstrap,
      audioDisabled: !this.options.audio,
      answerReady: false,
      connected: false,
      attachment: null,
      connectTimer: undefined,
    } as WebrtcNegotiation;
    const sink = this.createSink(negotiation);
    negotiation.sink = sink;
    const queueMetricsTimer = this.startRelayMetrics(sink);
    signal.addEventListener(
      "abort",
      () => {
        clearInterval(queueMetricsTimer);
        clearTimeout(negotiation.connectTimer);
        // Abort listeners run inside whatever callback stopped the attempt.
        isolate("WebRTC consumer detach", () =>
          negotiation.attachment?.detach("WebRTC consumer closed"),
        );
        isolate("WebRTC sink close", () => sink.close());
      },
      { once: true },
    );
    bridge.onClose(() => {
      this.stop(
        new ServiceUnavailableException("WebRTC bridge connection closed."),
        "bridge_connection_closed",
      );
    });
    return negotiation;
  }

  private createSink(negotiation: WebrtcNegotiation) {
    const { signal } = this.controller;
    const { bridge } = negotiation;
    return new QueuedScrcpyMediaSink({
      allowShortVideoBursts: true,
      allowClipboard: this.options.allowClipboard,
      isOpen: () => bridge.isOpen(),
      onClose: (listener) => bridge.onClose(listener),
      writeStatus: (payload) => bridge.sendDataChannel(JSON.parse(payload)),
      onVideoReset: (deadlineMs) => {
        if (signal.aborted) return;
        bridge.sendDataChannel({
          type: "webrtc-video-reset",
          deadlineMs,
        });
      },
      writeVideo: (payload, reset) => bridge.writeVideo(payload, reset),
      writeAudio: async (payload) => {
        if (negotiation.audioDisabled) return;
        try {
          await bridge.writeAudio(payload);
        } catch {
          this.disableAudio(negotiation);
        }
      },
      close: (code, reason) => {
        this.stop(undefined, mediaTerminationReason(code, reason));
        bridge.close();
      },
    });
  }

  private startRelayMetrics(sink: QueuedScrcpyMediaSink) {
    const sampleRelayMetrics = createRelayMetricsSampler();
    const queueMetricsTimer = setInterval(() => {
      const snapshotAt = Date.now();
      const snapshot = sink.snapshot();
      sink.sendStatus({
        type: "relay-metrics",
        metrics: {
          ...sampleRelayMetrics(snapshot, snapshotAt),
          sourceVideoFrames: snapshot.sourceVideoFrames,
        },
      });
    }, 1_000);
    queueMetricsTimer.unref?.();
    return queueMetricsTimer;
  }

  private disableAudio(
    negotiation: WebrtcNegotiation,
    message = "Audio relay stopped.",
  ) {
    if (negotiation.audioDisabled || this.controller.signal.aborted) return;
    negotiation.audioDisabled = true;
    negotiation.bridge.stopAudio();
    negotiation.sink.sendStatus({ type: "audio-disabled", message });
  }

  /** Sends the offer and resolves with the bridge's answer SDP. */
  private exchangeOffer(
    negotiation: WebrtcNegotiation,
    negotiatedProfile: string,
  ): Promise<string> {
    const { signal } = this.controller;
    const { bridge, bootstrap } = negotiation;
    const { sdp, iceAddresses, iceServers, maxFps, audio } = this.options;
    const offer: WebrtcBridgeOffer = {
      type: "offer",
      sdp,
      iceAddresses,
      stunUrls: iceServers,
      maxFps,
      audio,
      h264FmtpLine: bootstrap.sdpFmtpLine.replace(
        `profile-level-id=${bootstrap.profileLevelId}`,
        `profile-level-id=${negotiatedProfile}`,
      ),
      h264ProfileLevelId: bootstrap.profileLevelId,
    };
    let answerTimeout: NodeJS.Timeout | undefined;
    return awaitAttempt(
      new Promise<string>((resolve, reject) => {
        answerTimeout = setTimeout(
          () => reject(new Error("Timed out creating WebRTC answer.")),
          10_000,
        );
        bridge.listen({
          signal,
          onFailure: (error) =>
            this.stop(
              new ServiceUnavailableException("WebRTC bridge input closed."),
              error instanceof WebrtcCommandQueueFullError
                ? "bridge_command_queue_full"
                : "bridge_input_closed",
            ),
          onAudioFailure: () => this.disableAudio(negotiation),
          onLog: (message) => this.logDebug(message),
          onMessage: (message) =>
            this.handleNegotiationMessage(negotiation, message, resolve),
        });
        bridge.sendOffer(offer);
      }),
      signal,
    ).finally(() => clearTimeout(answerTimeout));
  }

  private handleNegotiationMessage(
    negotiation: WebrtcNegotiation,
    message: WebrtcBridgeMessage,
    resolveAnswer: (sdp: string) => void,
  ) {
    if (this.controller.signal.aborted) return;
    switch (message.type) {
      case "viewer-retiring":
        this.stop(undefined, message.message);
        break;
      case "control-unavailable":
        this.controls.abort();
        this.logDebug(`event=control_unavailable reason=${message.message}`);
        break;
      case "answer":
        resolveAnswer(message.sdp);
        break;
      case "state":
        this.logDebug(message.state);
        if (message.state === "connected") {
          negotiation.connected = true;
          this.attachMedia(negotiation);
        }
        break;
      case "video-resync-request":
        negotiation.attachment?.requestVideoReset(
          `webrtc:${message.message?.slice(0, 80) || "pli"}`,
        );
        break;
      case "audio-disabled":
        this.disableAudio(negotiation, message.message);
        break;
      default:
        this.handleBridgeMessage(negotiation.bridge, message);
    }
  }

  /**
   * The answer must reach the browser before its SRTP transport can accept
   * the cached GOP. Keep the bootstrap consumer alive across that gap.
   */
  private awaitPeerConnection(negotiation: WebrtcNegotiation) {
    negotiation.answerReady = true;
    negotiation.connectTimer = setTimeout(() => {
      this.stop(
        new ServiceUnavailableException("WebRTC peer did not connect."),
        "peer_connect_timeout",
      );
    }, connectTimeoutMs);
    negotiation.connectTimer.unref();
    this.attachMedia(negotiation);
  }

  /** Moves the viewer from the bootstrap consumer to live media once the peer connects. */
  private attachMedia(negotiation: WebrtcNegotiation) {
    if (
      !negotiation.answerReady ||
      !negotiation.connected ||
      this.controller.signal.aborted ||
      negotiation.attachment
    )
      return;
    clearTimeout(negotiation.connectTimer);
    const { bootstrap, sink } = negotiation;
    try {
      const attachment = bootstrap.attachMedia(sink);
      negotiation.attachment = attachment;
      if (!attachment) {
        throw new ServiceUnavailableException(
          "The video codec generation changed before WebRTC connected.",
        );
      }
      this.sourceAttemptId = attachment.sourceAttemptId;
      negotiation.detachBootstrap();
      this.logDebug(
        `media attached sourceAttemptId=${attachment.sourceAttemptId} consumerId=${attachment.consumerId}`,
      );
      sink.sendStatus({
        type: "webrtc-profile",
        consumerAttemptId: this.attemptId,
        sourceAttemptId: attachment.sourceAttemptId,
        profileLevelId: bootstrap.profileLevelId,
        width: bootstrap.width,
        height: bootstrap.height,
        actualEncoder: bootstrap.actualEncoder,
      });
      if (this.sharedProfile)
        sink.sendStatus({ type: "profile-shared", ...this.sharedProfile });
      settleInBackground(
        "WebRTC media consumer close",
        attachment.closed.then(() => {
          this.stop(undefined, "media_consumer_closed");
        }),
      );
    } catch (error) {
      this.stop(error, "source_attach_failed");
    }
  }

  private logDebug(message: string) {
    this.logger.debug(
      `[webrtc:${this.options.sessionId}:${this.attemptId}] ${message}`,
    );
  }

  private handleBridgeMessage(
    bridge: WebrtcBridge,
    message: Exclude<
      WebrtcBridgeMessage,
      {
        type:
          | "answer"
          | "state"
          | "video-resync-request"
          | "audio-disabled"
          | "control-unavailable"
          | "viewer-retiring";
      }
    >,
  ) {
    switch (message.type) {
      case "control":
        if (this.controls.signal.aborted) break;
        settleInBackground(
          "WebRTC control message",
          this.handleControlMessage(message.payload).then((payload) => {
            if (payload && !this.controls.signal.aborted)
              bridge.sendDataChannel(payload);
          }),
        );
        break;
      case "pointer-move": {
        if (this.controls.signal.aborted) break;
        const pointer = this.parseControlMessage(message.payload);
        if (
          pointer?.type === "touch" &&
          pointer.action === "pointer" &&
          pointer.eventType === "move"
        ) {
          void this.options
            .executeControl(pointer, this.controls.signal)
            .catch(() => {
              // A failed move is superseded by the next one or by the release.
            });
        }
        break;
      }
      case "metrics":
        bridge.sendDataChannel({
          type: "webrtc-bridge-metrics",
          metrics: message.metrics,
        });
        break;
      case "error":
        this.logger.warn(
          `[webrtc:${this.options.sessionId}:${this.attemptId}] ${message.message}`,
        );
        break;
      case "log":
        this.logger.debug(
          `[webrtc:${this.options.sessionId}:${this.attemptId}] ${message.message}`,
        );
        break;
    }
  }

  private async handleControlMessage(payload: unknown) {
    const message = this.parseControlMessage(payload);
    if (!message) {
      return {
        ok: false as const,
        code: "invalid_control",
        message: "Invalid viewer control message.",
      };
    }
    const id =
      typeof message.id === "string" ? message.id.slice(0, 128) : undefined;
    const reply = message.type !== "scroll" || Boolean(id);
    try {
      const result = await this.options.executeControl(
        message,
        this.controls.signal,
      );
      if (!reply) return;
      return {
        id,
        ok: true as const,
        ...result,
      };
    } catch (error) {
      if (reply) return { id, ...displayControlError(error) };
    }
  }

  private parseControlMessage(payload: unknown): DisplayControlRequest | null {
    if (!payload || typeof payload !== "object") {
      return null;
    }
    const record = payload as Record<string, unknown>;
    return typeof record.type === "string"
      ? (record as DisplayControlRequest)
      : null;
  }

  private negotiateH264Profile(
    offerSdp: string,
    bootstrap: ScrcpyVideoBootstrap,
  ): string {
    const match = findCompatibleH264Offer(offerSdp, bootstrap.profileLevelId);
    if (!match) {
      this.logger.warn(
        `WebRTC offer has no compatible H.264 profile for encoder SPS ${bootstrap.profileLevelId}.`,
      );
      throw new ConflictException({
        code: "h264_profile_incompatible",
        message: `Browser does not offer H.264 packetization-mode=1 for source profile ${bootstrap.profileLevelId}.`,
        sourceProfileLevelId: bootstrap.profileLevelId,
      });
    }
    // Pion matches the first two profile bytes literally. Use the equivalent
    // offered representation and retain the encoder level for the outgoing track.
    return match.profileLevelId.slice(0, 4) + bootstrap.profileLevelId.slice(4);
  }

  private assertBootstrapHasDimensions(bootstrap: ScrcpyVideoBootstrap): void {
    if (!bootstrap.width || !bootstrap.height) {
      throw new ConflictException({
        code: "h264_dimensions_missing",
        message:
          "The H.264 encoder did not report exact native dimensions in its SPS.",
      });
    }
  }
}

async function awaitAttempt<T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  let onAbort: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([work, cancelled]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
  }
}
