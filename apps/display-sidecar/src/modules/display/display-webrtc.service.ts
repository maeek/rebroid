import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { ScrcpyService } from "../scrcpy/scrcpy.service";
import type { ScrcpyStreamOptions } from "../scrcpy/scrcpy.types";
import { settleInBackground } from "../shared/fault-isolation";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import { DisplaySessionService } from "./display-session.service";
import { DisplayViewerAccessService } from "./display-viewer-access.service";
import type { DisplaySession } from "./display.types";
import { DisplayControlService } from "./display-control.service";
import {
  displaySourceOptions,
  resolveDisplayStreamProfile,
} from "./display-stream-profile";
import { DisplayWebrtcAttempt } from "./display-webrtc-attempt";
import { DisplayWebrtcIceHostResolver } from "./display-webrtc-ice-host";
import { DisplayWebrtcProcess } from "./display-webrtc-process";

type WebrtcOfferOptions = {
  sessionId: string;
  headers: IncomingHttpHeaders;
  signal?: AbortSignal;
  sdp: string;
  bitrate?: number;
  maxFps?: number;
  maxSize?: number;
  iFrameInterval?: number;
  audio: boolean;
};

const viewerIdHeader = "x-rebroid-viewer-id";
const peerRetirementTimeoutMs = 5_000;

type PeerRetirement = { available: Promise<boolean> };

type ViewerAttempt = {
  sessionId: string;
  sequence: number;
  attempt?: DisplayWebrtcAttempt;
  retirement?: PeerRetirement;
};

@Injectable()
export class DisplayWebrtcService implements OnModuleDestroy {
  private readonly active = new Map<string, ViewerAttempt>();
  private nextSequence = 0;
  private stopping = false;
  private readonly bridge: DisplayWebrtcProcess;
  private readonly maxPeers: number;
  private readonly iceHosts = new DisplayWebrtcIceHostResolver();
  private readonly logger = new Logger(DisplayWebrtcService.name);

  constructor(
    private readonly sessions: DisplaySessionService,
    private readonly scrcpy: ScrcpyService,
    private readonly config: SidecarConfigService,
    private readonly controls: DisplayControlService,
    private readonly features: SidecarFeatureService,
    private readonly access: DisplayViewerAccessService,
  ) {
    this.maxPeers = config.sessionMaxActive * 2;
    this.bridge = new DisplayWebrtcProcess(
      config.webrtcBridgePath,
      config.webrtcUdpPort,
      this.maxPeers,
    );
  }

  onModuleDestroy() {
    this.stopping = true;
    for (const { attempt } of this.active.values()) {
      attempt?.stop(undefined, "sidecar_shutdown");
    }
    this.bridge.close();
  }

  async createAnswer(options: WebrtcOfferOptions) {
    const { sessionId, sdp, signal } = options;
    const sequence = ++this.nextSequence;
    signal?.throwIfAborted();
    const admission = await this.access.admit(
      sessionId,
      options.headers,
      signal,
    );
    signal?.throwIfAborted();
    if (this.stopping)
      throw new ServiceUnavailableException("WebRTC is shutting down.");
    const { session } = admission;
    this.sessions.assertCapability(session, "video");
    this.features.assertWebrtcEnabled();
    const iceHost = this.resolveIceHost(options.headers.host);
    if (!iceHost) {
      throw new ConflictException("Could not determine WebRTC ICE host.");
    }
    // Resolve before attaching a source, so an unresolvable host costs no scrcpy start.
    const iceAddresses = await this.iceHosts.resolve(iceHost).catch(() => {
      this.logger.warn(
        "The WebRTC ICE host did not resolve. Set DISPLAY_WEBRTC_ICE_HOST to an address browsers can reach.",
      );
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: "display_ice_host_unresolved",
        message: "Could not resolve the WebRTC ICE host.",
      });
    });
    signal?.throwIfAborted();

    const sourceOptions = this.sourceOptions(options, session);
    await this.scrcpy.awaitProfileChange(sourceOptions);
    signal?.throwIfAborted();
    const viewerId = options.headers[viewerIdHeader];
    if (
      viewerId !== undefined &&
      (typeof viewerId !== "string" || !/^[a-f0-9]{32}$/.test(viewerId))
    ) {
      throw new BadRequestException("Invalid WebRTC viewer ID.");
    }
    // An offer without a viewer ID cannot replace an existing browser consumer.
    const key = JSON.stringify([
      sessionId,
      admission.accountSessionKey,
      viewerId ?? randomBytes(16).toString("hex"),
    ]);
    const previous = this.active.get(key);
    if (previous && previous.sequence > sequence) {
      throw new ConflictException("A newer offer already opened this viewer.");
    }
    if (!previous && this.active.size >= this.maxPeers) {
      throw new HttpException(
        {
          statusCode: 429,
          code: "display_peer_capacity_exceeded",
          message: "The display sidecar has reached its WebRTC viewer limit.",
        },
        429,
      );
    }

    const entry: ViewerAttempt = { sessionId, sequence };
    let bridgeAttemptId: string | undefined;
    const attempt = new DisplayWebrtcAttempt({
      sessionId,
      sdp,
      audio: sourceOptions.audio,
      allowClipboard: session.capabilities.includes("clipboard"),
      iceAddresses,
      maxFps: sourceOptions.maxFps,
      iceServers: this.config.webrtcStunUrls,
      attachSource: (sink) =>
        this.scrcpy.attachStream({ ...sourceOptions, sink }, "bootstrap"),
      waitForPeerRetirement: () => entry.retirement?.available,
      launchBridge: (signal, attemptId) => {
        bridgeAttemptId = attemptId;
        return this.bridge.connect(signal, attemptId);
      },
      executeControl: (request, connection) =>
        this.controls.execute(sessionId, request, connection),
      onFinish: () => {
        signal?.removeEventListener("abort", onAbandon);
        stopWatching();
        entry.attempt = undefined;
        const released = bridgeAttemptId
          ? this.bridge.retire(bridgeAttemptId)
          : undefined;
        if (released) this.trackPeerRetirement(key, entry, released);
        if (!entry.retirement && this.active.get(key) === entry)
          this.active.delete(key);
      },
    });
    const stopWatching = admission.watch(() =>
      attempt.stop(
        new NotFoundException("Display session not found."),
        "access_revoked",
      ),
    );
    const onAbandon = () => attempt.stop(signal?.reason, "offer_abandoned");
    signal?.addEventListener("abort", onAbandon, { once: true });
    if (signal?.aborted) {
      onAbandon();
      signal.throwIfAborted();
    }
    previous?.attempt?.stop(undefined, "viewer_replaced");
    entry.attempt = attempt;
    entry.retirement = previous?.retirement;
    this.active.set(key, entry);
    const answer = await attempt.run();
    return { ...answer, canControl: session.capabilities.includes("control") };
  }

  stopSession(sessionId: string) {
    for (const entry of this.active.values()) {
      if (entry.sessionId === sessionId) {
        entry.attempt?.stop(undefined, "display_session_closed");
      }
    }
  }

  private trackPeerRetirement(
    key: string,
    entry: ViewerAttempt,
    released: Promise<void>,
  ): void {
    const available = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), peerRetirementTimeoutMs);
      timer.unref();
      settleInBackground(
        "WebRTC peer retirement timer",
        released.then(() => {
          clearTimeout(timer);
          resolve(true);
        }),
      );
    });
    const retirement = { available };
    entry.retirement = retirement;
    settleInBackground(
      "WebRTC peer retirement",
      released.then(() => {
        const current = this.active.get(key);
        if (current?.retirement !== retirement) return;
        current.retirement = undefined;
        if (!current.attempt) this.active.delete(key);
      }),
    );
  }

  private sourceOptions(
    options: WebrtcOfferOptions,
    session: DisplaySession,
  ): Omit<ScrcpyStreamOptions, "sink"> {
    let profile: ReturnType<typeof resolveDisplayStreamProfile>;
    try {
      profile = resolveDisplayStreamProfile(options);
    } catch (error) {
      throw new ConflictException(
        error instanceof Error ? error.message : String(error),
      );
    }
    return {
      sessionId: options.sessionId,
      ...displaySourceOptions(session, {
        profile,
        audio: options.audio,
        externalAdb: this.config.externalAdbEnabled,
      }),
      onActivity: () => this.sessions.touch(options.sessionId),
    };
  }

  private resolveIceHost(requestHost: string | undefined) {
    if (this.config.webrtcIceHostOverride) {
      return this.config.webrtcIceHostOverride;
    }
    const first = requestHost?.split(",")[0]?.trim();
    if (!first) {
      return "";
    }
    return first.startsWith("[")
      ? first.slice(1, first.indexOf("]"))
      : first.split(":")[0];
  }
}
