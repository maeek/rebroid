import { randomUUID } from "node:crypto";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import { scrcpyVideoConfigurationChangedCloseCode } from "./scrcpy.types";
import type {
  ScrcpyAudioPacket,
  ScrcpyMediaSink,
  ScrcpyMediaSinkSnapshot,
  ScrcpyStreamAttachment,
  ScrcpyVideoBootstrap,
  ScrcpyVideoReset,
} from "./scrcpy.types";
import { codecConfiguration } from "../display/viewer/src/h264";
import { canReplayVideoGop } from "./scrcpy-media-queue";
import { isolate } from "../shared/fault-isolation";

const MAX_CACHED_GOP_SPAN_US = 2_000_000n;
const MAX_CACHED_GOP_BYTES = 16 * 1024 * 1024;
const warmBootstrapTimeoutMs = 3_000;
export const coldBootstrapTimeoutMs = 12_000;

type AttachmentOptions = {
  mode?: "bootstrap" | "media";
  negotiatedProfile?: string;
};

interface Consumer {
  id: string;
  sink: ScrcpyMediaSink;
  negotiatedProfile?: string;
  resolveClosed: () => void;
  detached: boolean;
  overflowTimer?: NodeJS.Timeout;
}

interface BootstrapWaiter {
  resolve: (bootstrap: ScrcpyVideoBootstrap) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class ScrcpyVideoBootstrapTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Timed out waiting ${timeoutMs}ms for H.264 configuration and IDR`);
  }
}

function emptyQueue(awaitingKeyFrame: boolean) {
  return {
    queuedFrames: 0,
    queuedBytes: 0,
    queueDepthMs: 0,
    droppedFrames: 0,
    awaitingKeyFrame,
  };
}

export class ScrcpySourceStream implements ScrcpyMediaSink {
  readonly sourceAttemptId = randomUUID();
  private readonly consumers = new Map<string, Consumer>();
  private readonly closeListeners = new Set<
    (code?: number, reason?: Buffer) => void
  >();
  private cachedConfig:
    (ScrcpyPacket & { format: ReturnType<typeof codecConfiguration> }) | null =
    null;
  private cachedGop: ScrcpyPacket[] = [];
  private cachedGopBytes = 0;
  private codecGeneration = 0;
  private readonly cachedStatuses = new Map<string, unknown>();
  private readonly bootstrapWaiters = new Set<BootstrapWaiter>();
  private actualEncoder: string | undefined;
  private videoReset?: ScrcpyVideoReset;
  private sourceVideoFrames = 0;
  private closed = false;

  constructor(
    private readonly onEmpty: () => void,
    private readonly onConsumerAdded: () => void,
    private readonly requestReset: (reason: string) => boolean,
  ) {}

  attach(
    sink: ScrcpyMediaSink,
    { mode = "media", negotiatedProfile }: AttachmentOptions = {},
  ): ScrcpyStreamAttachment {
    if (this.closed) {
      throw new Error("scrcpy source is closed");
    }
    const consumerId = randomUUID();
    let resolveClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      resolveClosed = resolve;
    });
    const consumer: Consumer = {
      id: consumerId,
      sink,
      negotiatedProfile,
      resolveClosed,
      detached: false,
    };
    this.consumers.set(consumerId, consumer);
    sink.onClose(() => this.detachConsumer(consumerId, false));
    this.replayCachedStatuses(sink);
    const replayedGop = this.replayCachedGop(consumer);
    if (this.videoReset && this.videoReset.deadlineMs > Date.now()) {
      sink.setVideoReset?.(this.videoReset);
    }
    this.onConsumerAdded();
    // SDP bootstrap needs only the current configuration and an IDR. A media
    // consumer needs the complete GOP to safely accept the next live delta.
    const needsKeyFrame =
      mode === "bootstrap" ? !this.hasVideoBootstrap() : !replayedGop;
    if (needsKeyFrame && sink.isOpen()) this.requestReset("consumer-attached");

    return {
      sourceAttemptId: this.sourceAttemptId,
      consumerId,
      closed,
      detach: (reason = "display consumer detached") => {
        if (!consumer.detached && consumer.sink.isOpen()) {
          consumer.sink.close(1000, reason);
        }
        this.detachConsumer(consumerId, false);
      },
      requestVideoReset: this.requestReset,
      // A source that never produced video may still be starting its server
      // or waiting for Android to boot; a running one recovers quickly.
      awaitVideoBootstrap: (
        timeoutMs = this.sourceVideoFrames > 0
          ? warmBootstrapTimeoutMs
          : coldBootstrapTimeoutMs,
      ) => this.awaitVideoBootstrap(timeoutMs),
    };
  }

  get videoCodecGeneration(): number {
    return this.codecGeneration;
  }

  getVideoSize() {
    const { width, height } = this.cachedConfig?.format ?? {};
    return width && height ? { width, height } : undefined;
  }

  consumerCount(): number {
    return this.consumers.size;
  }

  isOpen(): boolean {
    return !this.closed;
  }

  onClose(listener: (code?: number, reason?: Buffer) => void): void {
    this.closeListeners.add(listener);
  }

  sendStatus(payload: unknown): void {
    this.cacheStatus(payload);
    for (const consumer of this.openConsumers()) {
      consumer.sink.sendStatus(payload);
    }
  }

  setActualEncoder(actualEncoder: string): void {
    this.actualEncoder = actualEncoder;
  }

  setVideoReset(reset?: ScrcpyVideoReset): void {
    if (this.videoReset === reset) return;
    this.videoReset = reset;
    for (const consumer of this.openConsumers()) {
      consumer.sink.setVideoReset?.(reset);
    }
  }

  invalidateVideoBootstrap(): void {
    this.codecGeneration += 1;
    this.cachedConfig = null;
    this.cachedGop = [];
    this.cachedGopBytes = 0;
  }

  writeVideo(packet: ScrcpyPacket, completion?: (error?: Error) => void): void {
    const previousGeneration = this.codecGeneration;
    this.cacheVideoPacket(packet);
    this.resolveBootstrapWaiters();
    if (!packet.config) {
      this.sourceVideoFrames += 1;
    }
    for (const consumer of this.openConsumers()) {
      if (consumer.negotiatedProfile) {
        if (!this.cachedConfig) {
          continue;
        }
        if (
          packet.config &&
          previousGeneration !== this.codecGeneration &&
          !this.acceptsVideoFormat(consumer.negotiatedProfile)
        ) {
          this.detachConsumer(
            consumer.id,
            true,
            "Video codec configuration changed",
            scrcpyVideoConfigurationChangedCloseCode,
          );
          continue;
        }
      }
      this.writeConsumerVideo(consumer, packet);
    }
    completion?.();
  }

  writeAudio(
    packet: ScrcpyAudioPacket,
    completion?: (error?: Error) => void,
  ): void {
    for (const consumer of this.openConsumers()) {
      consumer.sink.writeAudio(packet, (error) => {
        if (error) {
          this.detachConsumer(consumer.id, true, error.message);
        }
      });
    }
    completion?.();
  }

  snapshot(): ScrcpyMediaSinkSnapshot {
    const snapshots = this.openConsumers().map(({ sink }) => sink.snapshot());
    return {
      sourceVideoFrames: this.sourceVideoFrames,
      sourceVideoBytes: snapshots[0]?.sourceVideoBytes ?? 0,
      sourceKeyFrames: snapshots[0]?.sourceKeyFrames ?? 0,
      lastKeyFrameBytes: snapshots[0]?.lastKeyFrameBytes ?? 0,
      sourceFrameSizeP95Bytes: snapshots[0]?.sourceFrameSizeP95Bytes ?? 0,
      sourceInterFrameP95Ms: snapshots[0]?.sourceInterFrameP95Ms ?? 0,
      lastVideoSequence: snapshots[0]?.lastVideoSequence,
      video: snapshots[0]?.video ?? emptyQueue(true),
      audio: snapshots[0]?.audio ?? emptyQueue(false),
      scrcpyReadToSinkWriteP95Ms: Math.max(
        0,
        ...snapshots.map(
          (snapshot) => snapshot.scrcpyReadToSinkWriteP95Ms ?? 0,
        ),
      ),
      scrcpyReadToSinkWriteP99Ms: Math.max(
        0,
        ...snapshots.map(
          (snapshot) => snapshot.scrcpyReadToSinkWriteP99Ms ?? 0,
        ),
      ),
      eventLoopUtilization: Math.max(
        0,
        ...snapshots.map((snapshot) => snapshot.eventLoopUtilization ?? 0),
      ),
      gcPauseP95Ms: Math.max(
        0,
        ...snapshots.map((snapshot) => snapshot.gcPauseP95Ms ?? 0),
      ),
    };
  }

  close(code = 1000, reason = "scrcpy source closed"): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    // One consumer or listener failing must not leave the others attached to a dead source.
    for (const consumer of [...this.consumers.values()]) {
      isolate("scrcpy consumer close", () => {
        if (consumer.sink.isOpen()) {
          consumer.sink.close(code, reason);
        }
      });
      isolate("scrcpy consumer detach", () =>
        this.detachConsumer(consumer.id, false),
      );
    }
    const reasonBuffer = Buffer.from(reason);
    for (const listener of this.closeListeners) {
      isolate("scrcpy source close listener", () =>
        listener(code, reasonBuffer),
      );
    }
    this.closeListeners.clear();
    this.cachedConfig = null;
    this.cachedGop = [];
    this.cachedGopBytes = 0;
    for (const waiter of this.bootstrapWaiters) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("scrcpy source closed before video bootstrap"));
    }
    this.bootstrapWaiters.clear();
    this.cachedStatuses.clear();
  }

  private openConsumers(): Consumer[] {
    const open: Consumer[] = [];
    for (const consumer of this.consumers.values()) {
      if (consumer.sink.isOpen()) {
        open.push(consumer);
      } else {
        this.detachConsumer(consumer.id, false);
      }
    }
    return open;
  }

  private detachConsumer(
    consumerId: string,
    closeSink: boolean,
    reason = "display consumer failed",
    closeCode = 1011,
  ): void {
    const consumer = this.consumers.get(consumerId);
    if (!consumer || consumer.detached) {
      return;
    }
    consumer.detached = true;
    clearTimeout(consumer.overflowTimer);
    this.consumers.delete(consumerId);
    if (closeSink) {
      isolate("scrcpy consumer close", () => {
        if (consumer.sink.isOpen()) consumer.sink.close(closeCode, reason);
      });
    }
    consumer.resolveClosed();
    if (!this.closed && this.consumers.size === 0) {
      this.onEmpty();
    }
  }

  private acceptsVideoFormat(negotiated: string): boolean {
    const format = this.cachedConfig?.format;
    if (!format?.pps || (format.width ?? 0) <= 0 || (format.height ?? 0) <= 0)
      return false;
    const current = format.profileLevelId;
    // The bridge sends new parameter sets with the next IDR on the same RTP track.
    // Profile and constraints stay fixed. A lower level fits the original negotiation.
    return (
      current.slice(0, 4) === negotiated.slice(0, 4) && current <= negotiated
    );
  }

  private cacheVideoPacket(packet: ScrcpyPacket): void {
    if (packet.config) {
      if (this.cachedConfig?.data.equals(packet.data)) {
        this.cachedConfig.timestampUs = packet.timestampUs;
      } else {
        this.codecGeneration++;
        this.cachedConfig = {
          ...packet,
          data: Buffer.from(packet.data),
          format: codecConfiguration(packet.data),
        };
      }
      // Even repeated parameter sets start a new GOP and must wait for its IDR.
      this.cachedGop = [];
      this.cachedGopBytes = 0;
      return;
    }
    if (!this.cachedConfig) {
      return;
    }
    if (packet.keyFrame) {
      this.cachedGop = [{ ...packet, data: Buffer.from(packet.data) }];
      this.cachedGopBytes = packet.data.byteLength;
      return;
    }
    const first = this.cachedGop[0];
    const last = this.cachedGop.at(-1);
    if (!first || !last) {
      return;
    }
    if (
      packet.timestampUs < last.timestampUs ||
      packet.timestampUs - first.timestampUs > MAX_CACHED_GOP_SPAN_US ||
      this.cachedGopBytes + packet.data.byteLength > MAX_CACHED_GOP_BYTES
    ) {
      this.cachedGop = [];
      this.cachedGopBytes = 0;
      return;
    }
    this.cachedGop.push({ ...packet, data: Buffer.from(packet.data) });
    this.cachedGopBytes += packet.data.byteLength;
  }

  private awaitVideoBootstrap(
    timeoutMs: number,
  ): Promise<ScrcpyVideoBootstrap> {
    let bootstrap: ScrcpyVideoBootstrap | null;
    try {
      bootstrap = this.videoBootstrap();
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
    if (bootstrap) {
      return Promise.resolve(bootstrap);
    }
    return new Promise((resolve, reject) => {
      const waiter: BootstrapWaiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          this.bootstrapWaiters.delete(waiter);
          reject(new ScrcpyVideoBootstrapTimeoutError(timeoutMs));
        }, timeoutMs),
      };
      waiter.timer.unref?.();
      this.bootstrapWaiters.add(waiter);
    });
  }

  private videoBootstrap(): ScrcpyVideoBootstrap | null {
    const config = this.cachedConfig;
    const keyFrame = this.cachedGop[0];
    if (!config || !keyFrame?.keyFrame) {
      return null;
    }
    const generation = this.codecGeneration;
    const isCurrent = () => !this.closed && this.codecGeneration === generation;
    const inspected = config.format;
    if (!inspected.sps || inspected.sps.length < 4)
      throw new Error("H.264 bootstrap configuration is missing SPS");
    const { width, height, profileLevelId } = inspected;
    return {
      isCurrent,
      attachMedia: (sink) => {
        if (!isCurrent()) {
          return null;
        }
        return this.attach(sink, { negotiatedProfile: profileLevelId });
      },
      configuration: Buffer.from(config.data),
      keyFrame: Buffer.from(keyFrame.data),
      configurationTimestampUs: config.timestampUs,
      keyFrameTimestampUs: keyFrame.timestampUs,
      actualEncoder: this.actualEncoder,
      width,
      height,
      profileLevelId,
      sdpFmtpLine: `level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=${profileLevelId}`,
    };
  }

  private hasVideoBootstrap(): boolean {
    return this.cachedConfig !== null && this.cachedGop[0]?.keyFrame === true;
  }

  private resolveBootstrapWaiters(): void {
    if (this.bootstrapWaiters.size === 0) {
      return;
    }
    let bootstrap: ScrcpyVideoBootstrap | null;
    try {
      bootstrap = this.videoBootstrap();
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      for (const waiter of this.bootstrapWaiters) {
        clearTimeout(waiter.timer);
        waiter.reject(failure);
      }
      this.bootstrapWaiters.clear();
      return;
    }
    if (!bootstrap) {
      return;
    }
    for (const waiter of this.bootstrapWaiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(bootstrap);
    }
    this.bootstrapWaiters.clear();
  }

  private cacheStatus(payload: unknown): void {
    if (!payload || typeof payload !== "object") {
      return;
    }
    const type = (payload as Record<string, unknown>).type;
    if (
      type === "ready" ||
      type === "encoder" ||
      type === "compatibility" ||
      type === "audio-disabled"
    ) {
      this.cachedStatuses.set(String(type), payload);
    }
  }

  private replayCachedStatuses(sink: ScrcpyMediaSink): void {
    for (const payload of this.cachedStatuses.values()) {
      sink.sendStatus(payload);
    }
  }

  private replayCachedGop(consumer: Consumer): boolean {
    const config = this.cachedConfig;
    if (!config) return false;
    this.writeConsumerVideo(consumer, config);
    // A partial GOP would leave the next live delta without its references.
    if (!canReplayVideoGop(this.cachedGop)) return false;
    for (const packet of this.cachedGop) {
      this.writeConsumerVideo(consumer, packet);
    }
    return true;
  }

  private writeConsumerVideo(consumer: Consumer, packet: ScrcpyPacket): void {
    const overflow = consumer.sink.writeVideo(packet, (error) => {
      if (error) this.detachConsumer(consumer.id, true, error.message);
    });
    if (!overflow) return;
    // Give this consumer one normal (one-second) GOP to recover locally.
    // The timer also handles a static display that produces no further frames.
    clearTimeout(consumer.overflowTimer);
    consumer.overflowTimer = setTimeout(() => {
      consumer.overflowTimer = undefined;
      if (
        !consumer.detached &&
        consumer.sink.isOpen() &&
        overflow.needsKeyFrame()
      ) {
        this.requestReset("consumer-queue-overflow");
      }
    }, 1_000);
    consumer.overflowTimer.unref();
  }
}
