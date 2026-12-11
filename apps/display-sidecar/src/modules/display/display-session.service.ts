import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ExternalAdbAttachments } from "../external-adb/external-adb-attachments";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import { isolate } from "../shared/fault-isolation";
import {
  CreateDisplaySessionBody,
  CreateDisplaySurfaceBody,
  DisplayNewDisplayConfig,
  DisplaySession,
  DisplaySurface,
  PublicDisplaySession,
} from "./display.types";

const MAIN_SURFACE_ID = "main";
const VIRTUAL_SURFACE_LIMIT = 1;
const DEFAULT_VIRTUAL_DISPLAY: DisplayNewDisplayConfig = {
  width: 1280,
  height: 720,
  dpi: 160,
};
const DEFAULT_DISPLAY_CAPABILITIES = [
  "video",
  "audio",
  "control",
  "clipboard",
  "files",
  "screenshot",
  "diagnostics",
] as const;
// External devices stream one surface: the phone screen or, when the verified
// attachment supports it, a headless desktop such as Samsung DeX.
const EXTERNAL_DESKTOP_SURFACE_ID = "desktop";
const externalDesktopDisplay = z.strictObject({
  width: z.number().int().min(640).max(3840),
  height: z.number().int().min(480).max(2160),
  dpi: z.number().int().min(120).max(640),
});
const externalCapability = z.enum([
  "video",
  "audio",
  "control",
  "clipboard",
  "screenshot",
]);

function deadlineMs(now: number, seconds: number): number {
  const deadline = new Date(now + seconds * 1000).getTime();
  if (!Number.isFinite(deadline)) throw new RangeError("Invalid time value");
  return deadline;
}

@Injectable()
export class DisplaySessionService {
  // Every stored expiry is at or after this time. Renewals may leave it early.
  private nextExpiryCheck = Infinity;
  private readonly sessions = new Map<string, DisplaySession>();
  private readonly closeListeners = new Set<(sessionId: string) => void>();

  constructor(
    private readonly config: SidecarConfigService,
    private readonly features: SidecarFeatureService,
    @Optional() private readonly attachments?: ExternalAdbAttachments,
  ) {}

  create(body: CreateDisplaySessionBody): PublicDisplaySession {
    if (!body.udid?.trim()) {
      throw new BadRequestException("udid is required.");
    }
    if (this.config.externalAdbEnabled) {
      if (
        !body.appId ||
        !z.uuid().safeParse(body.appId).success ||
        !body.ownerUserId ||
        body.ownerUserId.length > 200 ||
        body.runtimeId !== body.udid ||
        !this.validExternalSurface(body) ||
        body.displayId !== undefined ||
        (body.surfaceKind && body.surfaceKind !== "main") ||
        !Array.isArray(body.capabilities) ||
        !body.capabilities.includes("video") ||
        !body.capabilities.every(
          (capability) => externalCapability.safeParse(capability).success,
        )
      ) {
        throw new BadRequestException(
          "A verified external main display target is required.",
        );
      }
      const target = this.attachments!.requireVerified(body.udid, body.appId);
      if (
        body.surfaceId === EXTERNAL_DESKTOP_SURFACE_ID &&
        !target.virtualDisplays
      ) {
        throw new ConflictException(
          "This device cannot start a second display.",
        );
      }
    }

    this.purgeInactiveSessions();
    const reusable = this.findReusable(body);
    if (reusable) {
      this.extend(reusable);
      return this.toPublic(reusable);
    }

    if (this.sessions.size >= this.config.sessionMaxActive) {
      throw new HttpException(
        {
          statusCode: 429,
          code: "display_session_capacity_exceeded",
          message: "The display sidecar has reached its active session limit.",
        },
        429,
      );
    }

    const now = Date.now();
    const ttlSeconds = body.ttlSeconds ?? this.config.sessionTtlSeconds;
    const session: DisplaySession = {
      id: randomUUID(),
      appId: body.appId,
      runtimeId: body.runtimeId,
      udid: body.udid.trim(),
      ownerUserId: body.ownerUserId,
      surfaceId: body.surfaceId ?? MAIN_SURFACE_ID,
      surfaceKind: body.surfaceKind ?? "main",
      displayName:
        body.displayName ??
        (body.surfaceKind === "virtual" ? "Virtual display" : "Main display"),
      displayId: this.validDisplayId(body.displayId),
      newDisplay: body.newDisplay,
      status: "created",
      createdAt: new Date(now).toISOString(),
      lastActivityAt: now,
      expiresAt: deadlineMs(now, ttlSeconds),
      maxExpiresAt: deadlineMs(now, this.config.sessionMaxLifetimeSeconds),
      capabilities: this.normalizeCapabilities(body.capabilities),
    };

    this.sessions.set(session.id, session);
    this.nextExpiryCheck = Math.min(this.nextExpiryCheck, session.expiresAt);
    return this.toPublic(session);
  }

  createVirtualSurface(
    parentSessionId: string,
    body: CreateDisplaySurfaceBody = {},
  ): PublicDisplaySession {
    if (this.config.externalAdbEnabled) {
      throw new ConflictException("External devices support the main display.");
    }
    this.features.assertVirtualDisplayEnabled();
    const parent = this.get(parentSessionId);
    if (parent.surfaceKind !== "main") {
      throw new BadRequestException(
        "Virtual displays can only be added from the main display session.",
      );
    }

    const existing = [...this.sessions.values()].filter(
      (session) =>
        session.appId === parent.appId &&
        session.runtimeId === parent.runtimeId &&
        session.udid === parent.udid &&
        session.ownerUserId === parent.ownerUserId &&
        session.surfaceKind === "virtual",
    );
    if (existing.length >= VIRTUAL_SURFACE_LIMIT) {
      if (
        !this.sameCapabilities(existing[0].capabilities, parent.capabilities)
      ) {
        throw new ConflictException(
          "Close the existing virtual display before changing its capabilities.",
        );
      }
      this.extend(existing[0]);
      return this.toPublic(existing[0]);
    }

    return this.create({
      appId: parent.appId,
      runtimeId: parent.runtimeId,
      udid: parent.udid,
      ownerUserId: parent.ownerUserId,
      capabilities: parent.capabilities,
      surfaceId: `virtual-${randomUUID()}`,
      surfaceKind: "virtual",
      displayName: body.name?.trim() || "Virtual display",
      newDisplay: this.normalizeNewDisplay(body),
    });
  }

  list(): PublicDisplaySession[] {
    this.purgeInactiveSessions();
    return [...this.sessions.values()].map((session) => this.toPublic(session));
  }

  listInventory() {
    this.purgeInactiveSessions();
    return [...this.sessions.values()].map((session) => ({
      id: session.id,
      appId: session.appId,
      ...(this.config.externalAdbEnabled && { runtimeId: session.runtimeId }),
      ownerUserId: session.ownerUserId,
      status: session.status,
      createdAt: session.createdAt,
      lastActivityAt: new Date(session.lastActivityAt).toISOString(),
      expiresAt: new Date(session.expiresAt).toISOString(),
      capabilities: session.capabilities,
    }));
  }

  releaseForOwners(ownerUserIds: readonly string[]): number {
    this.purgeInactiveSessions();
    const owners = new Set(ownerUserIds);
    const released = [...this.sessions.values()].filter(
      (session) => session.ownerUserId && owners.has(session.ownerUserId),
    );
    for (const session of released) {
      session.status = "released";
      this.sessions.delete(session.id);
    }
    for (const session of released) this.notifyClosed(session.id);
    return released.length;
  }

  releaseForAttachment(attachmentId: string) {
    for (const session of this.sessions.values()) {
      if (session.runtimeId === attachmentId) this.release(session.id);
    }
  }

  get(id: string): DisplaySession {
    const session = this.find(id);
    if (!session) {
      throw new NotFoundException({
        statusCode: 404,
        code: "display_session_unavailable",
        message: "Display session not found.",
      });
    }
    return session;
  }

  find(id: string): DisplaySession | undefined {
    this.purgeInactiveSessions();
    return this.sessions.get(id);
  }

  getPublic(id: string): PublicDisplaySession {
    return this.toPublic(this.get(id));
  }

  touch(id: string) {
    const now = Date.now();
    if (now >= this.nextExpiryCheck) this.purgeInactiveSessions(now);
    const session = this.sessions.get(id);
    if (session) this.extend(session);
  }

  onClosed(listener: (sessionId: string) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  release(id: string): PublicDisplaySession {
    const session = this.get(id);
    session.status = "released";
    session.lastActivityAt = Date.now();
    const released = this.toPublic(session);
    this.sessions.delete(id);
    this.notifyClosed(id);
    return released;
  }

  releaseForApp(appId: string): PublicDisplaySession[] {
    const released = [...this.sessions.values()]
      .filter((session) => session.appId === appId)
      .map((session) => {
        session.status = "released";
        session.lastActivityAt = Date.now();
        return this.toPublic(session);
      });
    for (const session of released) {
      this.sessions.delete(session.id);
      this.notifyClosed(session.id);
    }
    return released;
  }

  releaseSurface(
    parentSessionId: string,
    surfaceId: string,
  ): PublicDisplaySession {
    const parent = this.get(parentSessionId);
    const surface = this.findActiveSurfaces(parent).find(
      (session) => session.surfaceId === surfaceId,
    );
    if (!surface) {
      throw new NotFoundException("Display surface not found.");
    }
    return this.closeVirtualSurface(surface);
  }

  releaseRuntimeSurface(
    appId: string,
    runtimeId: string,
    surfaceId: string,
    ownerUserId?: string,
  ): PublicDisplaySession {
    this.purgeInactiveSessions();
    const matchesRuntime = (session: DisplaySession) =>
      session.appId === appId &&
      session.runtimeId === runtimeId &&
      (session.ownerUserId ?? undefined) === ownerUserId;
    const direct = this.sessions.get(surfaceId);
    const surface =
      direct && matchesRuntime(direct)
        ? direct
        : [...this.sessions.values()].find(
            (session) =>
              session.surfaceId === surfaceId && matchesRuntime(session),
          );
    if (!surface) throw new NotFoundException("Display surface not found.");
    return this.closeVirtualSurface(surface);
  }

  private closeVirtualSurface(surface: DisplaySession): PublicDisplaySession {
    if (surface.surfaceKind === "main") {
      throw new BadRequestException("Main display surface cannot be closed.");
    }

    surface.status = "released";
    surface.lastActivityAt = Date.now();
    this.sessions.delete(surface.id);
    const released = this.toPublic(surface);
    this.notifyClosed(surface.id);
    return released;
  }

  activate(session: DisplaySession): void {
    this.get(session.id);
    this.assertCurrentAttachment(session);
    session.status = "active";
    this.extend(session);
  }

  assertCapability(session: DisplaySession, capability: string) {
    this.assertCurrentAttachment(session);
    const normalized = this.normalizeCapability(capability);
    if (!session.capabilities.includes(normalized)) {
      throw new BadRequestException({
        statusCode: 400,
        code: "missing_capability",
        capability: normalized,
        message: `Display session does not allow ${normalized}.`,
      });
    }
  }

  private assertCurrentAttachment(session: DisplaySession) {
    if (this.config.externalAdbEnabled) {
      this.attachments!.requireVerified(session.udid, session.appId);
    }
  }

  toPublic(session: DisplaySession): PublicDisplaySession {
    const surface = this.toSurface(session);
    return {
      id: session.id,
      appId: session.appId,
      surfaceId: session.surfaceId,
      surfaceKind: session.surfaceKind,
      displayName: session.displayName,
      displayId: session.displayId,
      newDisplay: session.newDisplay,
      status: session.status,
      createdAt: session.createdAt,
      lastActivityAt: surface.lastActivityAt,
      expiresAt: new Date(session.expiresAt).toISOString(),
      maxExpiresAt: new Date(session.maxExpiresAt).toISOString(),
      capabilities: session.capabilities,
      surface,
      surfaces: this.findActiveSurfaces(session).map((item) =>
        this.toSurface(item),
      ),
      streamPath: surface.streamPath,
      viewerPath: surface.viewerPath,
      webrtcOfferPath: surface.webrtcOfferPath,
    };
  }

  private validExternalSurface(body: CreateDisplaySessionBody) {
    if (body.surfaceId === EXTERNAL_DESKTOP_SURFACE_ID) {
      return externalDesktopDisplay.safeParse(body.newDisplay).success;
    }
    return (
      !body.newDisplay &&
      (body.surfaceId === undefined || body.surfaceId === MAIN_SURFACE_ID)
    );
  }

  private findReusable(body: CreateDisplaySessionBody) {
    const now = Date.now();
    const capabilities = this.normalizeCapabilities(body.capabilities);
    return [...this.sessions.values()].find((session) => {
      if (session.status === "released" || session.status === "expired") {
        return false;
      }
      if (session.expiresAt <= now) {
        return false;
      }
      return (
        session.udid === body.udid &&
        session.appId === body.appId &&
        session.runtimeId === body.runtimeId &&
        session.ownerUserId === body.ownerUserId &&
        session.surfaceKind === (body.surfaceKind ?? "main") &&
        session.surfaceId === (body.surfaceId ?? MAIN_SURFACE_ID) &&
        this.sameCapabilities(session.capabilities, capabilities)
      );
    });
  }

  private sameCapabilities(left: string[], right: string[]) {
    const normalizedLeft = this.normalizeCapabilities(left);
    const normalizedRight = this.normalizeCapabilities(right);
    return (
      normalizedLeft.length === normalizedRight.length &&
      normalizedLeft.every((capability) => normalizedRight.includes(capability))
    );
  }

  private normalizeCapabilities(capabilities?: string[]) {
    const normalized = (capabilities ?? [...DEFAULT_DISPLAY_CAPABILITIES])
      .map((capability) => capability.trim())
      .filter(Boolean);
    return [...new Set(normalized)];
  }

  private normalizeCapability(capability: string) {
    return capability.trim();
  }

  private purgeInactiveSessions(now = Date.now()) {
    this.nextExpiryCheck = Infinity;
    for (const [id, session] of this.sessions) {
      if (session.status === "released" || session.expiresAt <= now) {
        session.status = "expired";
        this.sessions.delete(id);
        // A close listener can reenter touch before the rest of the map is checked.
        this.nextExpiryCheck = -Infinity;
        this.notifyClosed(id);
      } else {
        this.nextExpiryCheck = Math.min(
          this.nextExpiryCheck,
          session.expiresAt,
        );
      }
    }
  }

  private notifyClosed(sessionId: string): void {
    // Close listeners stop streams for this session. They also run from socket data callbacks via
    // touch(), so a failure must not escape or skip the other listeners.
    for (const listener of this.closeListeners) {
      isolate(`display session ${sessionId} close listener`, () =>
        listener(sessionId),
      );
    }
  }

  private findActiveSurfaces(session: DisplaySession) {
    this.purgeInactiveSessions();
    return [...this.sessions.values()]
      .filter((candidate) => {
        if (candidate.status === "released" || candidate.status === "expired") {
          return false;
        }

        if (candidate.surfaceKind === "main" && candidate.id !== session.id) {
          return false;
        }

        return (
          candidate.appId === session.appId &&
          candidate.runtimeId === session.runtimeId &&
          candidate.udid === session.udid &&
          candidate.ownerUserId === session.ownerUserId &&
          candidate.capabilities.every((capability) =>
            session.capabilities.includes(capability),
          )
        );
      })
      .sort((left, right) => {
        if (left.surfaceKind !== right.surfaceKind) {
          return left.surfaceKind === "main" ? -1 : 1;
        }

        return left.createdAt.localeCompare(right.createdAt);
      });
  }

  private toSurface(session: DisplaySession): DisplaySurface {
    const prefix = this.config.externalAdbEnabled ? "/external-display" : "";
    return {
      id: session.surfaceId,
      sessionId: session.id,
      kind: session.surfaceKind,
      name: session.displayName,
      status: session.status,
      createdAt: session.createdAt,
      lastActivityAt: new Date(session.lastActivityAt).toISOString(),
      streamPath: `${prefix}/rebroid/display/stream?sessionId=${encodeURIComponent(session.id)}`,
      viewerPath: `${prefix}/viewer/display?sessionId=${encodeURIComponent(session.id)}&surfaceKind=${session.surfaceKind}`,
      webrtcOfferPath: `${prefix}/rebroid/display/public/sessions/${encodeURIComponent(session.id)}/webrtc/offer`,
      displayId: session.displayId,
      newDisplay: session.newDisplay,
    };
  }

  private normalizeNewDisplay(body: CreateDisplaySurfaceBody) {
    const width = this.dimension(body.width, DEFAULT_VIRTUAL_DISPLAY.width);
    const height = this.dimension(body.height, DEFAULT_VIRTUAL_DISPLAY.height);
    const dpi = this.dimension(body.dpi, DEFAULT_VIRTUAL_DISPLAY.dpi);

    return { width, height, dpi };
  }

  private dimension(value: number | undefined, fallback: number) {
    if (!Number.isFinite(value)) {
      return fallback;
    }

    return Math.min(Math.max(Math.round(value!), 1), 4096);
  }

  private validDisplayId(value: number | undefined) {
    if (!Number.isInteger(value) || value! < 0) {
      return undefined;
    }

    return value;
  }

  private extend(session: DisplaySession) {
    const now = Date.now();
    session.lastActivityAt = now;
    session.expiresAt = Math.min(
      now + this.config.sessionTtlSeconds * 1000,
      session.maxExpiresAt,
    );
    // The first renewal may shorten a caller-supplied TTL.
    this.nextExpiryCheck = Math.min(this.nextExpiryCheck, session.expiresAt);
  }
}
