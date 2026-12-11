import { settleMediaCall } from "./background.js";
import { configuredStreamProfile, displayRequestPath } from "./config.js";
import type {
  MediaWorkerMessage,
  ReconnectCause,
} from "./media-worker-protocol.js";
import { MseVideoPlayer } from "./mse-video-player.js";
import {
  emitViewerClipboard,
  emitViewerSessionExpired,
  emitViewerSessionReady,
  emitViewerStreamMetrics,
  emitViewerSize,
  emitViewerStreamStatus,
  statusFromCompatibility,
} from "./stream-status.js";
import type {
  DisplayTransport,
  PageLifecycle,
  ViewerConfig,
  ViewerUi,
} from "./types.js";
import type { ViewerPresentation } from "./viewer-presentation.js";

type DisplayStreamOptions = {
  config: ViewerConfig;
  ui: ViewerUi;
  lifecycle: PageLifecycle;
  presentation?: ViewerPresentation;
};

async function createAudioWorklet(): Promise<{
  context: AudioContext;
  output: GainNode;
  workerPort: MessagePort;
}> {
  if (!("AudioWorkletNode" in window)) {
    throw new Error("This browser does not support low-latency display audio.");
  }
  const context = new AudioContext({
    latencyHint: "interactive",
    sampleRate: 48_000,
  });
  try {
    await context.audioWorklet.addModule(
      new URL("./display-audio-worklet.js", import.meta.url),
    );
    const node = new AudioWorkletNode(context, "rebroid-audio", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    const output = context.createGain();
    node.connect(output).connect(context.destination);
    const channel = new MessageChannel();
    node.port.postMessage({ type: "connect", port: channel.port1 }, [
      channel.port1,
    ]);
    return { context, output, workerPort: channel.port2 };
  } catch (error) {
    settleMediaCall(context.close());
    throw error;
  }
}

function websocketUrl(config: ViewerConfig): string {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const streamParams = new URLSearchParams({
    sessionId: config.sessionId ?? "",
    audio: config.audio ? "1" : "0",
  });
  for (const [key, value] of Object.entries(config.streamDefaults)) {
    streamParams.set(key, config.params.get(key) ?? value);
  }
  return `${protocol}//${location.host}${displayRequestPath("/rebroid/display/stream")}?${streamParams.toString()}`;
}

type MetricsMessage = Extract<MediaWorkerMessage, { type: "metrics" }>;
type MseInitMessage = Extract<MediaWorkerMessage, { type: "mse-init" }>;
type ReconnectingMessage = Extract<
  MediaWorkerMessage,
  { type: "reconnecting" }
>;

function sequenceLag(
  received: number | undefined,
  presented: number | undefined,
): number | undefined {
  if (received === undefined || presented === undefined) return undefined;
  return (received - presented) >>> 0;
}

class DisplayStream {
  private worker: Worker | null = null;
  private workerReady = false;
  private audioContext: AudioContext | null = null;
  private audioOutput: GainNode | null = null;
  private audioWasRunning = false;
  private msePlayer: MseVideoPlayer | null = null;
  private mseVideo: HTMLVideoElement | null = null;
  private initialized = false;
  private requested = false;
  private active: boolean;
  private demandEpoch = 0;
  private terminal = false;
  private connectAt: number | undefined;
  private hasVisibleFrame = false;
  private readonly config: ViewerConfig;
  private readonly ui: ViewerUi;
  private readonly lifecycle: PageLifecycle;
  private readonly presentation: ViewerPresentation | undefined;

  constructor({ config, ui, lifecycle, presentation }: DisplayStreamOptions) {
    this.config = config;
    this.ui = ui;
    this.lifecycle = lifecycle;
    this.presentation = presentation;
    this.active = lifecycle.hasDemand();
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    const stopWatchingPresentation = presentation?.onChange((compact) => {
      if (this.audioOutput) this.audioOutput.gain.value = compact ? 0 : 1;
      if (!compact) this.resumeAudio();
    });
    const stopWatchingDemand = lifecycle.onDemandChange((next) =>
      this.changeDemand(next),
    );
    lifecycle.onClose(() => {
      stopWatchingDemand();
      stopWatchingPresentation?.();
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
      window.removeEventListener("pointerdown", this.resumeAudio);
      this.stopPermanently();
    });
  }

  async connect(): Promise<void> {
    this.requested = true;
    await this.start().catch(this.handleStartupError);
  }

  scheduleReconnect(): void {
    if (!this.active || this.terminal) return;
    this.worker?.postMessage({
      type: "reconnect",
      cause: {
        initiator: "main",
        category: "socket",
        generation: 0,
        detail: "Display consumer requested reconnection.",
      } satisfies ReconnectCause,
    });
  }

  private readonly onVisibilityChange = () => {
    this.worker?.postMessage({
      type: "visibility",
      visible: document.visibilityState === "visible",
    });
  };

  private readonly resumeAudio = () => {
    if (this.active && this.audioContext?.state === "suspended") {
      settleMediaCall(this.audioContext.resume());
    }
  };

  private changeDemand(next: boolean): void {
    if (this.active === next || this.terminal) return;
    this.active = next;
    this.demandEpoch += 1;
    if (this.workerReady) {
      this.worker?.postMessage({
        type: "demand",
        active: this.active,
        epoch: this.demandEpoch,
      });
    }
    if (!this.active) {
      if (this.msePlayer && this.mseVideo && this.hasVisibleFrame) {
        this.ui.preserveVideoFrame(this.mseVideo);
      }
      this.closeMsePlayer();
      this.audioWasRunning ||= this.audioContext?.state === "running";
      settleMediaCall(this.audioContext?.suspend());
    } else {
      if (this.audioWasRunning) {
        settleMediaCall(this.audioContext?.resume());
      }
      if (this.requested) void this.start().catch(this.handleStartupError);
    }
  }

  private showAudioDisabled(message?: unknown): void {
    emitViewerStreamStatus({
      code: "audio-disabled",
      severity: "info",
      blocking: false,
      message:
        typeof message === "string"
          ? message
          : "Audio capture is disabled for this stream.",
      transport: "websocket",
    });
  }

  private handleStatus(payload: Record<string, unknown>): void {
    if (payload.type === "compatibility") {
      const status = statusFromCompatibility({
        mode: payload.mode,
        message: payload.message,
        diagnostic: payload.diagnostic,
        transport: "websocket",
        hasVisibleFrame: this.hasVisibleFrame,
      });
      if (status) {
        emitViewerStreamStatus(status);
      }
      return;
    }
    if (payload.type === "clipboard" && typeof payload.text === "string") {
      if (this.presentation?.isCompact()) return;
      emitViewerClipboard(payload.text);
      return;
    }
    if (payload.type === "audio-disabled") {
      this.showAudioDisabled(payload.message);
      return;
    }
    if (payload.type === "reconnecting") {
      emitViewerStreamStatus({
        code: "reconnecting",
        severity: this.hasVisibleFrame ? "info" : "warning",
        blocking: !this.hasVisibleFrame,
        message:
          typeof payload.message === "string"
            ? payload.message
            : "Reconnecting live display...",
        transport: "websocket",
      });
    }
  }

  private handleMetrics(message: MetricsMessage): void {
    if (!this.msePlayer) {
      emitViewerStreamMetrics(message.metrics);
      return;
    }
    const nativeMetrics = this.msePlayer.snapshot(
      (message.metrics.sourceFps ?? 0) > 0,
    );
    const epoch = this.msePlayer.activeEpoch();
    if (epoch !== null) {
      this.worker?.postMessage({
        type: "watermark",
        epoch,
        decodedSequence: nativeMetrics.highestDecodedSequence,
        presentedSequence: nativeMetrics.highestPresentedSequence,
        presentedTimestampUs: nativeMetrics.highestPresentedTimestampUs,
      });
    }
    emitViewerStreamMetrics({
      ...message.metrics,
      ...nativeMetrics,
      renderer: "firefox-mse",
      decoderPreference: "native",
      presentationSequenceLag: sequenceLag(
        message.metrics.highestReceivedSequence,
        nativeMetrics.highestPresentedSequence,
      ),
    });
  }

  private handleMseInit(message: MseInitMessage): void {
    const video = this.mseVideo;
    if (!video) return;
    try {
      if (this.hasVisibleFrame) {
        this.ui.preserveVideoFrame(video);
      }
      this.msePlayer ??= this.createMsePlayer(video);
      this.msePlayer.initialize(
        message.codec,
        message.segment,
        message.sourcePtsOriginUs,
        message.epoch,
        { width: message.width, height: message.height },
      );
    } catch (error) {
      this.closeMsePlayer();
      this.worker?.postMessage({
        type: "use-webcodecs-fallback",
        epoch: message.epoch,
      });
      console.warn(
        "Firefox native WebSocket playback is unavailable; using WebCodecs.",
        error,
      );
    }
  }

  private handleRendererFallback(reason: string): void {
    const heldPicture =
      Boolean(this.msePlayer) && this.mseVideo && this.hasVisibleFrame
        ? this.ui.preserveVideoFrame(this.mseVideo)
        : false;
    this.closeMsePlayer();
    this.hasVisibleFrame = heldPicture;
    console.warn(
      "Firefox native WebSocket playback failed; using WebCodecs.",
      reason,
    );
  }

  private handleReconnecting(message: ReconnectingMessage): void {
    console.warn("Display stream consumer reconnecting.", message.cause);
    emitViewerStreamStatus({
      code: "reconnecting",
      severity: this.hasVisibleFrame ? "info" : "warning",
      blocking: !this.hasVisibleFrame,
      message: message.cause.detail,
      sessionId: this.config.sessionId,
      failureStage: message.cause.category,
      closeCode: message.cause.closeCode,
      transport: "websocket",
    });
    if (!this.hasVisibleFrame) {
      this.ui.showStatus(
        "Reconnecting…",
        "Reconnecting live display",
        "The app screen will resume when the connection returns.",
      );
    }
  }

  private handleSessionExpired(): void {
    this.stopPermanently();
    emitViewerSessionExpired("websocket", this.config.sessionId);
    this.ui.showFailure(
      "The display session ended. Open the viewer again to continue.",
    );
  }

  private handleFirstFrame(): void {
    emitViewerSessionReady("websocket", this.config.sessionId, this.connectAt);
    this.closeMsePlayer();
    this.hasVisibleFrame = true;
    this.ui.showCanvas();
  }

  private readonly handleWorkerMessage = (
    event: MessageEvent<MediaWorkerMessage>,
  ) => {
    const message = event.data;
    if (
      !this.active ||
      this.terminal ||
      message.demandEpoch !== this.demandEpoch
    )
      return;
    switch (message.type) {
      case "stream-requested":
        this.connectAt = message.at;
        return;
      case "first-frame":
        this.handleFirstFrame();
        return;
      case "resolution":
        emitViewerSize(message.width, message.height);
        return;
      case "status":
        this.handleStatus(message.payload);
        return;
      case "metrics":
        this.handleMetrics(message);
        return;
      case "mse-reset":
        this.msePlayer?.discardBefore(message.epoch);
        return;
      case "mse-init":
        this.handleMseInit(message);
        return;
      case "renderer-fallback":
        this.handleRendererFallback(message.reason);
        return;
      case "mse-segment":
        this.msePlayer?.appendMedia(message);
        return;
      case "reconnecting":
        this.handleReconnecting(message);
        return;
      case "session-expired":
        this.handleSessionExpired();
        return;
      case "fatal":
        this.showFailure(
          message.message,
          message.closeCode === 4409 ? "profile-conflict" : "playback",
          message.closeCode,
        );
        return;
    }
  };

  private createMsePlayer(video: HTMLVideoElement): MseVideoPlayer {
    const player = new MseVideoPlayer(
      video,
      (epoch, frame) => {
        if (
          !this.active ||
          this.msePlayer !== player ||
          player.activeEpoch() !== epoch
        ) {
          return;
        }
        emitViewerSessionReady(
          "websocket",
          this.config.sessionId,
          this.connectAt,
        );
        this.hasVisibleFrame = true;
        this.ui.showVideo();
        emitViewerSize(frame.width, frame.height);
        this.worker?.postMessage({ type: "mse-presented", epoch, ...frame });
      },
      (reason, epoch) => {
        if (this.active && this.msePlayer === player) {
          this.worker?.postMessage({ type: "mse-resync", reason, epoch });
        }
      },
    );
    return player;
  }

  private closeMsePlayer(): void {
    const previous = this.msePlayer;
    this.msePlayer = null;
    previous?.close();
  }

  private stopPermanently(): void {
    this.terminal = true;
    this.workerReady = false;
    this.worker?.postMessage({ type: "close" });
    this.worker = null;
    settleMediaCall(this.audioContext?.close());
    this.audioContext = null;
    this.audioOutput = null;
    this.closeMsePlayer();
    this.mseVideo = null;
  }

  private readonly handleStartupError = (error: unknown): void => {
    if (this.terminal) return;
    this.showFailure(
      error instanceof Error
        ? error.message
        : "The display media worker failed.",
      "startup",
    );
  };

  private showFailure(
    message: string,
    failureStage: string,
    closeCode?: number,
  ): void {
    this.stopPermanently();
    emitViewerStreamStatus({
      code: "stream-error",
      severity: "error",
      blocking: true,
      message,
      sessionId: this.config.sessionId,
      failureStage,
      closeCode,
      transport: "websocket",
    });
    this.ui.showFailure(message);
  }

  private canStart(): boolean {
    if (
      this.initialized ||
      !this.active ||
      this.terminal ||
      this.lifecycle.isClosing()
    ) {
      return false;
    }
    if (!this.config.sessionId) {
      this.ui.showFailure("Open the viewer again from the app page.");
      return false;
    }
    return true;
  }

  private hasPlaybackSupport(firefoxMse: boolean): boolean {
    const webCodecs = "VideoDecoder" in window && "EncodedVideoChunk" in window;
    if (
      !("Worker" in window) ||
      (!firefoxMse && !webCodecs) ||
      !("transferControlToOffscreen" in HTMLCanvasElement.prototype)
    ) {
      this.ui.showFailure(
        "WebSocket playback requires Worker, OffscreenCanvas, and either MediaSource or WebCodecs.",
      );
      return false;
    }
    return true;
  }

  private startWorker(): Worker {
    const worker = new Worker(
      new URL("./display-media-worker.js", import.meta.url),
      {
        type: "module",
        name: "rebroid-display-media",
      },
    );
    this.worker = worker;
    worker.addEventListener("message", this.handleWorkerMessage);
    worker.addEventListener("error", (event) => {
      this.handleStartupError(
        new Error(event.message || "The display media worker failed."),
      );
    });
    return worker;
  }

  // Returns the worklet port, undefined if audio is unavailable, or null
  // after the viewer closed.
  private async openAudio(): Promise<MessagePort | undefined | null> {
    try {
      const audio = await createAudioWorklet();
      if (this.terminal || this.lifecycle.isClosing()) {
        audio.workerPort.close();
        settleMediaCall(audio.context.close());
        return null;
      }
      this.audioContext = audio.context;
      this.audioOutput = audio.output;
      this.audioOutput.gain.value = this.presentation?.isCompact() ? 0 : 1;
      if (!this.active) {
        this.audioWasRunning = this.audioContext.state === "running";
        settleMediaCall(this.audioContext.suspend());
      }
      return audio.workerPort;
    } catch (error) {
      if (this.active && !this.terminal) {
        this.showAudioDisabled(
          error instanceof Error ? error.message : undefined,
        );
      }
      return undefined;
    }
  }

  private async start(): Promise<void> {
    if (!this.canStart()) return;
    const firefoxMse =
      navigator.userAgent.includes("Firefox/") && "MediaSource" in window;
    if (!this.hasPlaybackSupport(firefoxMse)) return;

    this.initialized = true;
    this.ui.showStatus(
      "Waiting for the first frame…",
      "Waiting for the first frame",
      "The app screen will appear here.",
    );
    this.startWorker();
    const canvas = document.getElementById("screen");
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("Viewer canvas is missing.");
    }
    const video = document.getElementById("screen-video");
    if (firefoxMse && video instanceof HTMLVideoElement) {
      this.mseVideo = video;
    }
    const offscreen = canvas.transferControlToOffscreen();
    const transfer: Transferable[] = [offscreen];
    // Startup stays synchronous without audio.
    const audioPort = this.config.audio ? await this.openAudio() : undefined;
    if (audioPort === null) return;
    if (audioPort) transfer.push(audioPort);
    if (!this.worker || this.terminal || this.lifecycle.isClosing()) return;
    this.worker.postMessage(
      {
        type: "init",
        url: websocketUrl(this.config),
        canvas: offscreen,
        audio: Boolean(audioPort),
        audioPort,
        effectiveProfile: configuredStreamProfile(this.config, "websocket"),
        renderer: firefoxMse ? "mse" : "webcodecs",
        visible: document.visibilityState === "visible",
        demand: this.active,
        demandEpoch: this.demandEpoch,
      },
      transfer,
    );
    this.workerReady = true;
    window.addEventListener("pointerdown", this.resumeAudio, { passive: true });
  }
}

export function createDisplayStream(
  options: DisplayStreamOptions,
): DisplayTransport {
  const stream = new DisplayStream(options);
  return {
    connect: () => stream.connect(),
    scheduleReconnect: () => stream.scheduleReconnect(),
  };
}
