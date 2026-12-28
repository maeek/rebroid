import type { DisplaySession as PublicDisplaySession } from "@rebroid/core/contracts/android-runtime";
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { ExternalAdbAttachments } from "../external-adb/external-adb-attachments";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import {
  activeSurfacesOf,
  deadlineMs,
  EXTERNAL_DESKTOP_SURFACE_ID,
  isReusableFor,
  isValidExternalCreate,
  MAIN_SURFACE_ID,
  normalizeCapabilities,
  normalizeNewDisplay,
  sameCapabilities,
  toSurface,
  validDisplayId,
} from "./display-session-shape";
import { DisplaySessionStore } from "./display-session-store";
import type { DisplaySession } from "./display.types";
import type {
  CreateDisplaySession,
  CreateDisplaySurface,
} from "./display.schemas";

const VIRTUAL_SURFACE_LIMIT = 1;
/** How long a session may outlive the last time its access was confirmed. */
const CONFIRMED_ACCESS_SECONDS = 3600;

@Injectable()
export class DisplaySessionService {
  private readonly sessions = new DisplaySessionStore();

  constructor(
    private readonly config: SidecarConfigService,
    private readonly features: SidecarFeatureService,
    @Optional() private readonly attachments?: ExternalAdbAttachments,
  ) {}

  create(body: CreateDisplaySession): PublicDisplaySession {
    if (!body.udid?.trim()) {
      throw new BadRequestException("udid is required.");
    }
    if (this.config.externalAdbEnabled) this.assertExternalTarget(body);

    this.sessions.purge();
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

    const session = this.newSession(body);
    this.sessions.add(session);
    return this.toPublic(session);
  }

  private assertExternalTarget(body: CreateDisplaySession) {
    if (!isValidExternalCreate(body)) {
      throw new BadRequestException(
        "A verified external main display target is required.",
      );
    }
    const target = this.attachments!.requireVerified(body.udid, body.appId);
    if (
      body.surfaceId === EXTERNAL_DESKTOP_SURFACE_ID &&
      !target.virtualDisplays
    ) {
      throw new ConflictException("This device cannot start a second display.");
    }
  }

  private newSession(body: CreateDisplaySession): DisplaySession {
    const now = Date.now();
    const ttlSeconds = body.ttlSeconds ?? this.config.sessionTtlSeconds;
    return {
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
      displayId: validDisplayId(body.displayId),
      newDisplay: body.newDisplay,
      status: "created",
      createdAt: new Date(now).toISOString(),
      lastActivityAt: now,
      expiresAt: deadlineMs(now, ttlSeconds),
      maxExpiresAt: deadlineMs(
        now,
        this.config.sessionMaxLifetimeSeconds ?? CONFIRMED_ACCESS_SECONDS,
      ),
      capabilities: normalizeCapabilities(body.capabilities),
    };
  }

  createVirtualSurface(
    parentSessionId: string,
    body: CreateDisplaySurface = {},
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

    const existing = this.sessions
      .values()
      .filter(
        (session) =>
          session.appId === parent.appId &&
          session.runtimeId === parent.runtimeId &&
          session.udid === parent.udid &&
          session.ownerUserId === parent.ownerUserId &&
          session.surfaceKind === "virtual",
      );
    if (existing.length >= VIRTUAL_SURFACE_LIMIT) {
      if (!sameCapabilities(existing[0].capabilities, parent.capabilities)) {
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
      newDisplay: normalizeNewDisplay(body),
    });
  }

  listInventory() {
    this.sessions.purge();
    return this.sessions.values().map((session) => ({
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
    this.sessions.purge();
    const owners = new Set(ownerUserIds);
    const released = this.sessions
      .values()
      .filter(
        (session) => session.ownerUserId && owners.has(session.ownerUserId),
      );
    for (const session of released) {
      session.status = "released";
      this.sessions.delete(session.id);
    }
    for (const session of released) this.sessions.notifyClosed(session.id);
    return released.length;
  }

  releaseForAttachment(attachmentId: string) {
    for (const session of this.sessions.live()) {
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
    this.sessions.purge();
    return this.sessions.get(id);
  }

  getPublic(id: string): PublicDisplaySession {
    return this.toPublic(this.get(id));
  }

  touch(id: string) {
    this.sessions.purgeIfDue(Date.now());
    const session = this.sessions.get(id);
    if (session) this.extend(session);
  }

  /**
   * Call only after the account's access was confirmed for this session. Moves
   * the lifetime cap; the idle expiry still needs activity.
   */
  renewLifetime(session: DisplaySession) {
    if (this.config.sessionMaxLifetimeSeconds !== undefined) return;
    session.maxExpiresAt = deadlineMs(Date.now(), CONFIRMED_ACCESS_SECONDS);
  }

  onClosed(listener: (sessionId: string) => void): () => void {
    return this.sessions.onClosed(listener);
  }

  release(id: string): PublicDisplaySession {
    const session = this.get(id);
    session.status = "released";
    session.lastActivityAt = Date.now();
    const released = this.toPublic(session);
    this.sessions.delete(id);
    this.sessions.notifyClosed(id);
    return released;
  }

  releaseForApp(appId: string): PublicDisplaySession[] {
    const released = this.sessions
      .values()
      .filter((session) => session.appId === appId)
      .map((session) => {
        session.status = "released";
        session.lastActivityAt = Date.now();
        return this.toPublic(session);
      });
    for (const session of released) {
      this.sessions.delete(session.id);
      this.sessions.notifyClosed(session.id);
    }
    return released;
  }

  releaseRuntimeSurface(
    appId: string,
    runtimeId: string,
    surfaceId: string,
    ownerUserId?: string,
  ): PublicDisplaySession {
    this.sessions.purge();
    const matchesRuntime = (session: DisplaySession) =>
      session.appId === appId &&
      session.runtimeId === runtimeId &&
      (session.ownerUserId ?? undefined) === ownerUserId;
    const direct = this.sessions.get(surfaceId);
    const surface =
      direct && matchesRuntime(direct)
        ? direct
        : this.sessions
            .values()
            .find(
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
    this.sessions.notifyClosed(surface.id);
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
    const normalized = capability.trim();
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
    const surface = toSurface(session, this.config.externalAdbEnabled);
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
        toSurface(item, this.config.externalAdbEnabled),
      ),
      streamPath: surface.streamPath,
      viewerPath: surface.viewerPath,
      webrtcOfferPath: surface.webrtcOfferPath,
    };
  }

  private findReusable(body: CreateDisplaySession) {
    const now = Date.now();
    const capabilities = normalizeCapabilities(body.capabilities);
    return this.sessions
      .values()
      .find((session) => isReusableFor(session, body, capabilities, now));
  }

  private findActiveSurfaces(session: DisplaySession) {
    this.sessions.purge();
    return activeSurfacesOf(session, this.sessions.values());
  }

  private extend(session: DisplaySession) {
    this.sessions.extend(session, this.config.sessionTtlSeconds);
  }
}
