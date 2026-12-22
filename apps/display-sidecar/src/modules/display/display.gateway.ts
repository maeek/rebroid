import {
  Logger,
  NotFoundException,
  UnauthorizedException,
  Optional,
} from "@nestjs/common";
import { OnGatewayConnection, WebSocketGateway } from "@nestjs/websockets";
import { IncomingMessage } from "node:http";
import { WebSocket, type RawData } from "ws";
import { createRelayMetricsSampler } from "./display-relay-metrics";
import { DisplayViewerLag } from "./display-viewer-lag";
import { QueuedScrcpyMediaSink } from "../scrcpy/scrcpy-media-sink";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import { DisplaySessionService } from "./display-session.service";
import { DisplayViewerAccessService } from "./display-viewer-access.service";
import type { ScrcpyStreamAttachment } from "../scrcpy/scrcpy.types";
import type { DisplaySession } from "./display.types";
import {
  displaySourceOptions,
  resolveDisplayStreamProfile,
} from "./display-stream-profile";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { closeReason } from "../shared/fault-isolation";

/** One viewer socket's media relay state. */
interface ViewerStream {
  sink: QueuedScrcpyMediaSink;
  lag: DisplayViewerLag;
  attachment: ScrcpyStreamAttachment | null;
}

@WebSocketGateway({
  path: "/rebroid/display/stream",
  perMessageDeflate: false,
})
export class DisplayGateway implements OnGatewayConnection {
  private readonly logger = new Logger(DisplayGateway.name);

  constructor(
    private readonly sessions: DisplaySessionService,
    private readonly scrcpy: ScrcpyService,
    private readonly access: DisplayViewerAccessService,
    @Optional() private readonly config?: SidecarConfigService,
  ) {}

  async handleConnection(client: WebSocket, request: IncomingMessage) {
    try {
      const url = new URL(request.url ?? "", "http://display-sidecar.local");
      const sessionId = url.searchParams.get("sessionId");

      if (!sessionId) {
        client.close(1008, "Missing sessionId");
        return;
      }

      const admission = await this.access.admit(sessionId, request.headers);
      if (client.readyState !== WebSocket.OPEN) return;
      const { session } = admission;
      this.sessions.assertCapability(session, "video");
      const profile = resolveDisplayStreamProfile({
        maxSize: url.searchParams.get("maxSize"),
        maxFps: url.searchParams.get("maxFps"),
        bitrate: url.searchParams.get("bitrate"),
      });
      const sourceOptions = {
        sessionId,
        ...displaySourceOptions(session, {
          profile,
          audio: url.searchParams.get("audio") === "1",
          externalAdb: Boolean(this.config?.externalAdbEnabled),
        }),
      };
      await this.scrcpy.awaitProfileChange(sourceOptions);
      if (client.readyState !== WebSocket.OPEN) return;
      const lag = new DisplayViewerLag();
      const stream: ViewerStream = {
        lag,
        sink: this.createSink(client, session, sourceOptions, lag),
        attachment: null,
      };
      client.on("message", (data, isBinary) =>
        this.handleViewerMessage(stream, data, isBinary),
      );
      const queueMetricsTimer = this.startRelayMetrics(stream);
      let stopWatching: (() => void) | undefined;
      try {
        stopWatching = admission.watch(() => {
          client.close(4404, "Display session not found.");
          stream.attachment?.detach("Viewer access revoked");
        });
        stream.attachment = this.scrcpy.attachStream({
          ...sourceOptions,
          sink: stream.sink,
          onActivity: () => {
            this.sessions.touch(sessionId);
          },
        });
        const { sharedProfile } = stream.attachment;
        if (sharedProfile)
          stream.sink.sendStatus({ type: "profile-shared", ...sharedProfile });
        await stream.attachment.closed;
      } finally {
        stopWatching?.();
        clearInterval(queueMetricsTimer);
        stream.attachment?.detach("WebSocket consumer closed");
        if (!stream.attachment) stream.sink.dispose();
      }
    } catch (error) {
      this.closeAfterFailure(client, error);
    }
  }

  private createSink(
    client: WebSocket,
    session: DisplaySession,
    { bitrate, audio }: { bitrate: number; audio: boolean },
    lag: DisplayViewerLag,
  ) {
    // Allow one frame interval of buffered video at 30 fps before waiting for a flush.
    const videoHighWaterBytes = Math.ceil(bitrate / 8 / 30);
    return new QueuedScrcpyMediaSink({
      allowShortVideoBursts: true,
      allowClipboard: session.capabilities.includes("clipboard"),
      isOpen: () => client.readyState === WebSocket.OPEN,
      onClose: (listener) => client.once("close", listener),
      writeStatus: (payload) => client.send(payload),
      writeVideo: (payload) => {
        const flushed = this.writeBinary(client, payload);
        const caughtUp = lag.sent();
        if (
          client.bufferedAmount >= videoHighWaterBytes ||
          client.readyState !== WebSocket.OPEN
        ) {
          return flushed;
        }
        // The socket accepted this frame. A delayed write callback alone
        // should not turn an ADB packet burst into a congested video queue.
        void flushed.catch(() => client.terminate());
        return caughtUp;
      },
      // Another viewer of this stream may have asked for sound.
      writeAudio: async (payload) => {
        if (audio) await this.writeBinary(client, payload);
      },
      close: (code, reason) =>
        client.close(
          code,
          reason === undefined ? undefined : closeReason(reason),
        ),
    });
  }

  /** Accepts only the bounded resync and watermark messages from the viewer. */
  private handleViewerMessage(
    stream: ViewerStream,
    data: RawData,
    isBinary: boolean,
  ) {
    const { attachment } = stream;
    if (
      isBinary ||
      Array.isArray(data) ||
      data.byteLength > 512 ||
      !attachment
    ) {
      return;
    }
    try {
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      if (
        message.type === "video-resync-request" &&
        typeof message.reason === "string" &&
        message.reason.length <= 120 &&
        Number.isInteger(message.generation)
      ) {
        attachment.requestVideoReset(
          `websocket:${message.reason.slice(0, 100)}`,
        );
        return;
      }
      if (
        message.type === "video-received" &&
        typeof message.sequence === "number"
      )
        stream.lag.received(message.sequence);
    } catch {
      // Media sockets accept only these bounded messages.
    }
  }

  private startRelayMetrics(stream: ViewerStream) {
    const { sink } = stream;
    const sampleRelayMetrics = createRelayMetricsSampler();
    const queueMetricsTimer = setInterval(() => {
      sink.sendStatus({
        type: "relay-metrics",
        metrics: sampleRelayMetrics(sink.snapshot(), Date.now()),
      });
    }, 1_000);
    queueMetricsTimer.unref?.();
    return queueMetricsTimer;
  }

  private closeAfterFailure(client: WebSocket, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Display stream failed: ${message}`);
    if (client.readyState !== WebSocket.OPEN) return;
    client.close(this.failureCloseCode(error), closeReason(message));
  }

  private failureCloseCode(error: unknown) {
    if (error instanceof NotFoundException) return 4404;
    if (error instanceof UnauthorizedException) return 1008;
    return 1011;
  }

  private writeBinary(client: WebSocket, payload: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      if (client.readyState !== WebSocket.OPEN) {
        reject(new Error("Display WebSocket is closed."));
        return;
      }
      client.send(payload, { binary: true }, (error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }
}
