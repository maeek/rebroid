import type { ViewerTransportFallback } from "@rebroid/core/android/viewer-stream";
import { runInBackground, settleMediaCall } from "./background.js";
import {
  PermanentWebrtcError,
  preferH264PacketizationModeOne,
  requestWebrtcAnswer,
  waitForConnected,
  waitForIceGathering,
  WebrtcServerError,
  WebrtcSessionExpiredError,
} from "./webrtc-negotiation.js";
import type {
  ControlChannel,
  PageLifecycle,
  ViewerConfig,
  ViewerUi,
  ViewerRelayMetrics,
} from "./types.js";
import { configuredStreamProfile } from "./config.js";
import { reconnectDelayMs } from "./reconnect-delay.js";
import { DisplaySizePresentationTracker } from "./display-size-presentation.js";
import {
  AdaptiveJitterBufferController,
  startWebrtcMetricsMonitor,
} from "./webrtc-metrics-monitor.js";
import type { ViewerPresentation } from "./viewer-presentation.js";
import {
  emitViewerSessionExpired,
  emitViewerSessionReady,
  emitViewerStreamStatus,
  emitViewerSize,
  hasViewerPresented,
} from "./stream-status.js";
import { viewerStartupBudgetMs } from "./startup-budget.js";
import {
  rememberWebrtcUnreachable,
  switchToWebsocket,
} from "./transport-fallback.js";

type WebrtcStreamOptions = {
  config: ViewerConfig;
  video: HTMLVideoElement;
  controlChannel: ControlChannel;
  ui: ViewerUi;
  lifecycle: PageLifecycle;
  presentation?: ViewerPresentation;
  getRelayMetrics: () => ViewerRelayMetrics | null;
};

// Attempts in a row that fail in WebRTC itself before the viewer moves to
// WebSocket. A failed offer request or a device without video does not count,
// because WebSocket would fail as well.
const maxFailedAttempts = 2;
const webrtcFailureStages = new Set(["server", "connection", "first-frame"]);
// Before the first frame the device may still be booting or starting its
// encoder, so the viewer keeps trying quietly within its start-up budget.
const webrtcStartupRetryDelaysMs = [250, 500, 1_000] as const;
const iceDisconnectedGraceMs = 5_000;
function waitForFirstVideoFrame(
  video: HTMLVideoElement,
  signal: AbortSignal,
): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("WebRTC connected but no video frame arrived."));
    }, 10_000);
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener("loadeddata", onFrame);
      video.removeEventListener("playing", onFrame);
      video.removeEventListener("error", onError);
      signal.removeEventListener("abort", onAbort);
    };
    const onFrame = () => {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        cleanup();
        resolve();
      }
    };
    const onError = () => {
      cleanup();
      reject(new Error("WebRTC video playback failed."));
    };
    const onAbort = () => {
      cleanup();
      reject(signal.reason);
    };
    video.addEventListener("loadeddata", onFrame);
    video.addEventListener("playing", onFrame);
    video.addEventListener("error", onError);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function clearVideo(video: HTMLVideoElement): void {
  const stream = video.srcObject;
  video.pause();
  video.removeAttribute("src");
  video.srcObject = null;
  if (stream instanceof MediaStream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
}

function closePeer(
  peer: RTCPeerConnection | null,
  video: HTMLVideoElement,
): void {
  clearVideo(video);
  peer?.close();
}

function waitForTrack(
  connection: RTCPeerConnection,
  video: HTMLVideoElement,
  isAudioAudible: () => boolean,
  jitterController: AdaptiveJitterBufferController,
  signal: AbortSignal,
): Promise<void> {
  const mediaStream = new MediaStream();
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("WebRTC connected but no video track arrived."));
    }, 6000);
    const cleanup = () => {
      clearTimeout(timeout);
      connection.removeEventListener("track", onTrack);
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(new Error("WebRTC attempt ended before its video track arrived."));
    };
    const onTrack = (event: RTCTrackEvent) => {
      jitterController.add(event.receiver);
      if (event.track.kind !== "video") {
        if (!event.streams.length) mediaStream.addTrack(event.track);
        return;
      }
      const [stream] = event.streams;
      const previous = video.srcObject;
      if (stream) {
        video.srcObject = stream;
      } else {
        mediaStream.addTrack(event.track);
        video.srcObject = mediaStream;
      }
      if (previous instanceof MediaStream && previous !== video.srcObject) {
        for (const track of previous.getTracks()) track.stop();
      }
      runInBackground(
        "Video playback",
        playVideoWithAutoplayFallback(video, isAudioAudible(), signal),
      );
      cleanup();
      resolve();
    };
    connection.addEventListener("track", onTrack);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function playVideoWithAutoplayFallback(
  video: HTMLVideoElement,
  audioRequested: boolean,
  signal: AbortSignal,
): Promise<void> {
  video.muted = !audioRequested;
  try {
    await video.play();
  } catch {
    if (signal.aborted) return;
    video.muted = true;
    await video.play().catch(() => {
      // Even muted autoplay can be blocked; resumeOnPointer retries on the next gesture.
    });
  }
}

type RetirementReason =
  | "viewer_suspended"
  | "viewer_page_closed"
  | "viewer_playback_recovery"
  | "viewer_first_frame_recovery"
  | "viewer_connection_recovery";

type WebrtcAnswer = Awaited<ReturnType<typeof requestWebrtcAnswer>>;

// One peer connection attempt. Its failure stage and video reset deadline
// change while the attempt progresses.
type WebrtcAttempt = {
  generation: number;
  connection: RTCPeerConnection;
  jitterController: AdaptiveJitterBufferController;
  signal: AbortSignal;
  reliableChannel: RTCDataChannel;
  movementChannel: RTCDataChannel;
  failureStage: string;
  videoResetDeadline: number;
  isCurrent: () => boolean;
  recoverCurrent: (reason: string) => void;
};

const retirementReasons: Record<
  string,
  "viewer_playback_recovery" | "viewer_first_frame_recovery"
> = {
  playback: "viewer_playback_recovery",
  "first-frame": "viewer_first_frame_recovery",
};

function createViewerId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

class WebrtcStream {
  private readonly viewerId = createViewerId();
  private readonly displaySizePresentation =
    new DisplaySizePresentationTracker();
  private peer: RTCPeerConnection | null = null;
  private activeControl: RTCDataChannel | null = null;
  private terminalFailure = false;
  private stopMetricsMonitor: (() => void) | null = null;
  private stopConnectionMonitor: (() => void) | null = null;
  private retryTimer = 0;
  private retriesUsed = 0;
  private startupRetriesUsed = 0;
  private startupDeadline = 0;
  private reconnectCount = 0;
  private attempt: WebrtcAttempt | null = null;
  private failedAttempts = 0;
  private peerGeneration = 0;
  private attemptAbort: AbortController | null = null;
  private consumerAttemptId: string | undefined;
  private heldPicture = false;
  private started = false;
  private hadDemand: boolean;
  private readonly config: ViewerConfig;
  private readonly video: HTMLVideoElement;
  private readonly controlChannel: ControlChannel;
  private readonly ui: ViewerUi;
  private readonly lifecycle: PageLifecycle;
  private readonly presentation: ViewerPresentation | undefined;
  private readonly getRelayMetrics: () => ViewerRelayMetrics | null;

  constructor(options: WebrtcStreamOptions) {
    this.config = options.config;
    this.video = options.video;
    this.controlChannel = options.controlChannel;
    this.ui = options.ui;
    this.lifecycle = options.lifecycle;
    this.presentation = options.presentation;
    this.getRelayMetrics = options.getRelayMetrics;
    this.hadDemand = this.lifecycle.hasDemand();
    const stopWatchingPresentation = this.presentation?.onChange(() =>
      this.applyAudibility(),
    );
    this.video.addEventListener("pointerdown", () => this.resumeOnPointer(), {
      passive: true,
    });
    const unsubscribeDemand = this.lifecycle.onDemandChange((active) =>
      this.changeDemand(active),
    );
    this.lifecycle.onClose(() => {
      unsubscribeDemand();
      stopWatchingPresentation?.();
      this.clearRetry();
      closePeer(this.retireAttempt("viewer_page_closed"), this.video);
    });
  }

  async connect(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.restartStartupBudget();
    await this.connectAttempt();
  }

  scheduleReconnect(): void {
    this.retryOrFail("WebRTC reconnection requested.");
  }

  private isAudioAudible(): boolean {
    return this.config.audio && !this.presentation?.isCompact();
  }

  private applyAudibility(): void {
    const audible = this.isAudioAudible();
    const signal = this.attemptAbort?.signal;
    if (audible && signal && this.video.srcObject) {
      runInBackground(
        "Video playback",
        playVideoWithAutoplayFallback(this.video, audible, signal),
      );
    } else {
      this.video.muted = !audible;
    }
  }

  private resumeOnPointer(): void {
    if (!this.lifecycle.hasDemand()) return;
    if (this.isAudioAudible()) {
      this.video.muted = false;
    }
    settleMediaCall(this.video.play());
  }

  private changeDemand(active: boolean): void {
    if (active === this.hadDemand) return;
    this.hadDemand = active;
    if (!this.started || this.terminalFailure || this.lifecycle.isClosing())
      return;
    if (active) {
      // Time hidden before the first frame does not count against start-up.
      if (!hasViewerPresented()) this.restartStartupBudget();
      this.displaySizePresentation.beginRecovery(performance.now());
      void this.connectAttempt().catch(() =>
        this.retryOrFail("WebRTC resume failed."),
      );
      return;
    }
    this.clearRetry();
    this.retriesUsed = 0;
    this.displaySizePresentation.cancelPending();
    if (this.peer && !this.heldPicture)
      this.heldPicture = this.ui.preserveVideoFrame(this.video);
    closePeer(this.retireAttempt("viewer_suspended"), this.video);
  }

  private restartStartupBudget(): void {
    this.startupDeadline = performance.now() + viewerStartupBudgetMs;
    this.startupRetriesUsed = 0;
  }

  private scheduleAttempt(delayMs: number): void {
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = 0;
      runInBackground("WebRTC connection attempt", this.connectAttempt());
    }, delayMs);
  }

  private clearRetry(): void {
    if (!this.retryTimer) return;
    window.clearTimeout(this.retryTimer);
    this.retryTimer = 0;
  }

  private retireAttempt(reason: RetirementReason): RTCPeerConnection | null {
    if (this.activeControl?.readyState === "open") {
      try {
        this.activeControl.send(
          JSON.stringify({ type: "viewer-retiring", reason }),
        );
      } catch {
        // The channel may close before the peer can deliver its final notice.
      }
    }
    this.activeControl = null;
    this.attempt = null;
    this.attemptAbort?.abort();
    this.attemptAbort = null;
    this.stopMetricsMonitor?.();
    this.stopMetricsMonitor = null;
    this.stopConnectionMonitor?.();
    this.stopConnectionMonitor = null;
    const retiringPeer = this.peer;
    this.peer = null;
    return retiringPeer;
  }

  private failPermanently(
    reason: string,
    sessionExpired = false,
    failureStage?: string,
  ): void {
    if (
      this.terminalFailure ||
      this.lifecycle.isClosing() ||
      !this.lifecycle.hasDemand()
    ) {
      return;
    }
    this.terminalFailure = true;
    this.clearRetry();
    if (sessionExpired) {
      emitViewerSessionExpired("webrtc", this.config.sessionId);
    } else {
      emitViewerStreamStatus({
        code: "stream-error",
        severity: "error",
        blocking: true,
        message: reason,
        sessionId: this.config.sessionId,
        consumerAttemptId: this.consumerAttemptId,
        failureStage,
        transport: "webrtc",
      });
    }
    closePeer(this.retireAttempt("viewer_connection_recovery"), this.video);
    this.ui.showFailure(reason);
  }

  private retryOrFail(reason: string, failureStage = "peer-recovery"): void {
    if (
      !this.started ||
      this.terminalFailure ||
      this.lifecycle.isClosing() ||
      !this.lifecycle.hasDemand() ||
      this.retryTimer
    ) {
      return;
    }
    const stage = this.attempt?.failureStage;
    if (stage && webrtcFailureStages.has(stage)) {
      this.failedAttempts += 1;
      if (this.failedAttempts >= maxFailedAttempts) {
        // Usually blocked UDP, which stays. Other faults may be temporary.
        if (stage === "connection") rememberWebrtcUnreachable();
        this.leaveForWebsocket("connection");
        return;
      }
    }
    this.displaySizePresentation.beginRecovery(performance.now());
    this.reconnectCount += 1;
    if (!this.heldPicture)
      this.heldPicture = this.ui.preserveVideoFrame(this.video);
    this.retireAttempt(
      retirementReasons[failureStage] ?? "viewer_connection_recovery",
    )?.close();
    if (!hasViewerPresented()) {
      this.retryStartup(reason, failureStage);
      return;
    }
    const delayMs = reconnectDelayMs(this.retriesUsed);
    this.retriesUsed += 1;
    emitViewerStreamStatus({
      code: "reconnecting",
      severity: "info",
      blocking: !this.heldPicture,
      message: reason,
      sessionId: this.config.sessionId,
      consumerAttemptId: this.consumerAttemptId,
      failureStage,
      transport: "webrtc",
    });
    this.scheduleAttempt(delayMs);
  }

  /** Retries a viewer that has not shown video yet, without reporting a lost connection. */
  private retryStartup(reason: string, failureStage: string): void {
    if (performance.now() >= this.startupDeadline) {
      console.warn("WebRTC startup timed out.", reason);
      this.failPermanently(
        `The live display did not start: ${reason}`,
        false,
        failureStage,
      );
      return;
    }
    const delayMs =
      webrtcStartupRetryDelaysMs[
        Math.min(this.startupRetriesUsed, webrtcStartupRetryDelaysMs.length - 1)
      ]!;
    this.startupRetriesUsed += 1;
    console.debug("WebRTC startup retry.", reason);
    this.scheduleAttempt(delayMs);
  }

  private monitorConnection(
    connection: RTCPeerConnection,
    currentGeneration: number,
  ): () => void {
    let disconnectedTimer = 0;
    const clearDisconnectedTimer = () => {
      if (disconnectedTimer) {
        window.clearTimeout(disconnectedTimer);
        disconnectedTimer = 0;
      }
    };
    const check = () => {
      if (
        this.peer !== connection ||
        this.peerGeneration !== currentGeneration
      ) {
        clearDisconnectedTimer();
        return;
      }
      if (
        connection.connectionState === "failed" ||
        connection.connectionState === "closed" ||
        connection.iceConnectionState === "failed" ||
        connection.iceConnectionState === "closed"
      ) {
        clearDisconnectedTimer();
        this.retryOrFail(
          `WebRTC connection ${connection.connectionState}/${connection.iceConnectionState}.`,
        );
        return;
      }
      if (connection.iceConnectionState === "disconnected") {
        if (!disconnectedTimer) {
          disconnectedTimer = window.setTimeout(() => {
            disconnectedTimer = 0;
            if (
              this.peer === connection &&
              connection.iceConnectionState === "disconnected"
            ) {
              this.retryOrFail(
                "WebRTC ICE remained disconnected for 5 seconds.",
              );
            }
          }, iceDisconnectedGraceMs);
        }
        return;
      }
      clearDisconnectedTimer();
    };
    connection.addEventListener("connectionstatechange", check);
    connection.addEventListener("iceconnectionstatechange", check);
    return () => {
      clearDisconnectedTimer();
      connection.removeEventListener("connectionstatechange", check);
      connection.removeEventListener("iceconnectionstatechange", check);
    };
  }

  private canAttempt(): boolean {
    if (
      this.lifecycle.isClosing() ||
      !this.lifecycle.hasDemand() ||
      this.terminalFailure ||
      this.peer
    )
      return false;
    if (!this.config.sessionId) {
      this.failPermanently("Open the viewer again from the app page.");
      return false;
    }
    if (!("RTCPeerConnection" in window)) {
      this.failPermanently("This browser does not support WebRTC playback.");
      return false;
    }
    return true;
  }

  private beginAttempt(): WebrtcAttempt {
    if (!this.heldPicture) {
      const title =
        hasViewerPresented() && this.retriesUsed
          ? "Reconnecting live display"
          : "Connecting to live display";
      this.ui.showStatus(
        `${title}…`,
        title,
        "The app screen will appear here.",
      );
    }
    const generation = ++this.peerGeneration;
    this.consumerAttemptId = undefined;
    const connection = new RTCPeerConnection();
    const jitterController = new AdaptiveJitterBufferController();
    const controller = new AbortController();
    const { signal } = controller;
    this.attemptAbort = controller;
    this.peer = connection;
    const isCurrent = () =>
      !signal.aborted &&
      this.lifecycle.hasDemand() &&
      !this.lifecycle.isClosing() &&
      this.peer === connection &&
      this.peerGeneration === generation;
    this.stopConnectionMonitor = this.monitorConnection(connection, generation);
    const attempt: WebrtcAttempt = {
      generation,
      connection,
      jitterController,
      signal,
      failureStage: "signaling",
      videoResetDeadline: 0,
      isCurrent,
      recoverCurrent: (reason) => {
        if (isCurrent()) this.retryOrFail(reason, attempt.failureStage);
      },
      ...this.openDataChannels(connection, isCurrent, signal),
    };
    const videoTransceiver = connection.addTransceiver("video", {
      direction: "recvonly",
    });
    preferH264PacketizationModeOne(videoTransceiver);
    if (this.config.audio) {
      connection.addTransceiver("audio", { direction: "recvonly" });
    }
    this.video.muted = !this.isAudioAudible();
    this.attempt = attempt;
    return attempt;
  }

  private openDataChannels(
    connection: RTCPeerConnection,
    isCurrent: () => boolean,
    signal: AbortSignal,
  ) {
    const reliableChannel = connection.createDataChannel("rebroid-control", {
      ordered: true,
    });
    this.activeControl = reliableChannel;
    const movementChannel = connection.createDataChannel("rebroid-pointer", {
      ordered: false,
      maxRetransmits: 0,
    });
    reliableChannel.addEventListener(
      "close",
      () => {
        if (isCurrent()) this.controlChannel.connect();
      },
      { once: true, signal },
    );
    return { reliableChannel, movementChannel };
  }

  private leaveForWebsocket(fallback?: ViewerTransportFallback): void {
    this.terminalFailure = true;
    this.retireAttempt("viewer_connection_recovery")?.close();
    switchToWebsocket(fallback);
  }

  private startPlaybackMonitor(
    attempt: WebrtcAttempt,
    answer: WebrtcAnswer,
  ): void {
    const { connection, signal, reliableChannel, jitterController } = attempt;
    const reportSize = () =>
      emitViewerSize(this.video.videoWidth, this.video.videoHeight);
    this.video.addEventListener("resize", reportSize, { signal });
    reportSize();
    this.stopMetricsMonitor = startWebrtcMetricsMonitor({
      peer: connection,
      video: this.video,
      effectiveProfile: configuredStreamProfile(this.config, "webrtc"),
      getRelayMetrics: () =>
        reliableChannel.readyState === "open" ? this.getRelayMetrics() : null,
      getReconnectCount: () => this.reconnectCount,
      jitterController,
      negotiatedProfileLevelId: answer.profileLevelId,
      onStall: () => {
        if (attempt.failureStage === "playback")
          attempt.recoverCurrent("WebRTC video stopped presenting frames.");
      },
      waitingForVideoReset: () =>
        performance.now() < attempt.videoResetDeadline,
      reliableChannel,
      displaySizePresentation: this.displaySizePresentation,
    });
  }

  private useAnswer(attempt: WebrtcAttempt, answer: WebrtcAnswer) {
    this.consumerAttemptId = answer.attemptId;
    this.controlChannel.useDataChannels(
      attempt.reliableChannel,
      attempt.movementChannel,
      (remainingMs) => {
        attempt.videoResetDeadline =
          performance.now() + Math.min(remainingMs, 3_000);
      },
      answer.canControl,
    );
    const trackReady = waitForTrack(
      attempt.connection,
      this.video,
      () => this.isAudioAudible(),
      attempt.jitterController,
      attempt.signal,
    ).then(() => {
      if (attempt.isCurrent()) this.startPlaybackMonitor(attempt, answer);
    });
    void trackReady.catch(() => {
      // The caller awaits trackReady; this only covers a remote description
      // failure that happens before it does.
    });
    return trackReady;
  }

  private async startPlayback(
    attempt: WebrtcAttempt,
    answer: WebrtcAnswer,
    offerAt: number,
    trackReady: Promise<void>,
  ): Promise<void> {
    const { connection, signal } = attempt;
    attempt.failureStage = "connection";
    await connection.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    await waitForConnected(connection, signal);
    attempt.failureStage = "first-frame";
    if (!this.heldPicture && !this.retriesUsed && attempt.isCurrent()) {
      this.ui.showStatus(
        "Waiting for the first frame…",
        "Waiting for the first frame",
        "The app screen will appear here.",
      );
    }
    await trackReady;
    await waitForFirstVideoFrame(this.video, signal);
    if (!attempt.isCurrent()) {
      connection.close();
      return;
    }
    this.heldPicture = false;
    attempt.failureStage = "playback";
    this.ui.showVideo();
    emitViewerSessionReady("webrtc", this.config.sessionId, offerAt);
    this.retriesUsed = 0;
    this.failedAttempts = 0;
  }

  private handleAttemptError(attempt: WebrtcAttempt, error: unknown): void {
    if (attempt.isCurrent()) {
      const reason =
        error instanceof Error ? error.message : "WebRTC recovery failed.";
      if (error instanceof PermanentWebrtcError) {
        this.failPermanently(
          reason,
          error instanceof WebrtcSessionExpiredError,
          attempt.failureStage,
        );
      } else {
        if (error instanceof WebrtcServerError) attempt.failureStage = "server";
        this.retryOrFail(reason, attempt.failureStage);
      }
    } else if (attempt.connection.connectionState !== "closed") {
      attempt.connection.close();
    }
  }

  private async connectAttempt(): Promise<void> {
    if (!this.canAttempt()) return;
    const attempt = this.beginAttempt();
    const { connection, signal } = attempt;
    try {
      const offer = await connection.createOffer();
      signal.throwIfAborted();
      await connection.setLocalDescription(offer);
      await waitForIceGathering(connection, signal);
      signal.throwIfAborted();
      const offerAt = performance.timeOrigin + performance.now();
      const answer = await requestWebrtcAnswer(
        this.config.sessionId!,
        this.config,
        this.viewerId,
        connection.localDescription?.sdp ?? offer.sdp,
        signal,
      );
      if (answer.transport === "websocket") {
        if (attempt.isCurrent()) this.leaveForWebsocket(answer.fallback);
        else connection.close();
        return;
      }
      signal.throwIfAborted();
      const trackReady = this.useAnswer(attempt, answer);
      await this.startPlayback(attempt, answer, offerAt, trackReady);
    } catch (error) {
      this.handleAttemptError(attempt, error);
    }
  }
}

export function createWebrtcStream(options: WebrtcStreamOptions) {
  const stream = new WebrtcStream(options);
  return {
    connect: () => stream.connect(),
    scheduleReconnect: () => stream.scheduleReconnect(),
  };
}
