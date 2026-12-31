import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { DisplaySessionService } from "./display-session.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";

const createService = (sessionMaxActive = 64) =>
  new DisplaySessionService(
    {
      sessionTtlSeconds: 900,
      sessionMaxLifetimeSeconds: 3600,
      sessionMaxActive,
    } as SidecarConfigService,
    new SidecarFeatureService(),
  );

test("display sessions default to canonical capability labels", () => {
  const service = createService();
  const session = service.create({ udid: "127.0.0.1:5555" });

  assert.deepEqual(session.capabilities, [
    "video",
    "audio",
    "control",
    "clipboard",
    "files",
    "screenshot",
    "diagnostics",
  ]);
});

test("display sessions reuse a matching live session", () => {
  const service = createService();
  const first = service.create({ udid: "127.0.0.1:5555", appId: "app-1" });
  const second = service.create({ udid: "127.0.0.1:5555", appId: "app-1" });

  assert.equal(second.id, first.id);
  assert.equal(service.listInventory().length, 1);
});

test("runtime-scoped virtual surface release works with multiple main sessions", () => {
  const features = new SidecarFeatureService();
  features.apply({
    revision: 1,
    features: [
      { key: "feature.display-virtual", effective: true },
      { key: "feature.display-webrtc", effective: true },
    ],
  });
  const sessions = new DisplaySessionService(
    {
      sessionTtlSeconds: 900,
      sessionMaxLifetimeSeconds: 3600,
      sessionMaxActive: 8,
    } as SidecarConfigService,
    features,
  );
  const scope = {
    appId: "app",
    runtimeId: "runtime",
    ownerUserId: "owner",
    udid: "127.0.0.1:5555",
  };
  const viewOnly = sessions.create({ ...scope, capabilities: ["video"] });
  const control = sessions.create({
    ...scope,
    capabilities: ["video", "control"],
  });
  const surface = sessions.createVirtualSurface(control.id);
  const closed: string[] = [];
  sessions.onClosed((sessionId) => closed.push(sessionId));
  assert.throws(
    () => sessions.releaseRuntimeSurface("app", "old", surface.id, "owner"),
    /not found/,
  );
  assert.throws(
    () => sessions.releaseRuntimeSurface("app", "runtime", surface.id, "other"),
    /not found/,
  );
  assert.throws(
    () =>
      sessions.releaseRuntimeSurface("other", "runtime", surface.id, "owner"),
    /not found/,
  );
  assert.throws(
    () =>
      sessions.releaseRuntimeSurface("app", "runtime", viewOnly.id, "owner"),
    /cannot be closed/,
  );
  assert.equal(
    sessions.releaseRuntimeSurface("app", "runtime", surface.id, "owner")
      .status,
    "released",
  );
  assert.deepEqual(
    sessions.listInventory().map((session) => session.id),
    [viewOnly.id, control.id],
  );
  assert.deepEqual(closed, [surface.id]);
});

test("released and expired sessions are purged", (t) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const service = createService();
  const released = service.create({
    udid: "127.0.0.1:5555",
    appId: "released",
  });
  service.release(released.id);
  assert.equal(service.listInventory().length, 0);

  service.create({ udid: "127.0.0.1:5555", appId: "expired", ttlSeconds: 1 });
  vi.advanceTimersByTime(1000);
  assert.equal(service.listInventory().length, 0);
});

test("activity can observe expiry without throwing out of the stream heartbeat", (t) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const service = createService();
  const session = service.create({ udid: "127.0.0.1:5555" });
  const closed: string[] = [];
  service.onClosed((id) => closed.push(id));

  vi.advanceTimersByTime(900_001);
  assert.doesNotThrow(() => service.touch(session.id));
  assert.deepEqual(closed, [session.id]);
  assert.throws(() => service.get(session.id), /Display session not found/);
});

test("renewal can shorten the initial TTL and must respect the absolute lifetime", (t) => {
  vi.useFakeTimers({ toFake: ["Date"], now: 0 });
  const service = createService();
  const first = service.create({ udid: "first", ttlSeconds: 5000 });
  const other = service.create({ udid: "other", ttlSeconds: 5000 });
  const closed: string[] = [];
  service.onClosed((id) => closed.push(id));
  service.touch(first.id);
  vi.advanceTimersByTime(900_000);
  service.touch(other.id);
  assert.deepEqual(closed, [first.id]);
  for (let i = 0; i < 4; i++) {
    vi.advanceTimersByTime(600_000);
    service.touch(other.id);
  }
  const visible = service.getPublic(other.id);
  assert.equal(visible.lastActivityAt, new Date(3_300_000).toISOString());
  assert.equal(visible.surface.lastActivityAt, visible.lastActivityAt);
  assert.equal(visible.expiresAt, visible.maxExpiresAt);
  vi.advanceTimersByTime(300_000);
  service.touch(other.id);
  assert.deepEqual(closed, [first.id, other.id]);
});

test("reentrant activity during expiry cannot revive a second expired session", (t) => {
  vi.useFakeTimers({ toFake: ["Date"], now: 0 });
  const service = createService();
  const first = service.create({ udid: "first", ttlSeconds: 1 });
  const second = service.create({ udid: "second", ttlSeconds: 1.0005 });
  const closed: string[] = [];
  service.onClosed((id) => {
    closed.push(id);
    if (id === first.id) service.touch(second.id);
  });
  vi.advanceTimersByTime(1000);
  service.touch("absent");
  assert.deepEqual(closed, [first.id, second.id]);
  assert.deepEqual(service.listInventory(), []);
});

test("an invalid initial deadline never occupies a session slot", () => {
  const service = createService(1);
  assert.throws(
    () => service.create({ udid: "bad", ttlSeconds: Infinity }),
    RangeError,
  );
  assert.ok(service.create({ udid: "valid" }).id);
});

test("display sessions reject new work at capacity", () => {
  const service = createService(1);
  service.create({ udid: "127.0.0.1:5555", appId: "first" });

  assert.throws(
    () => service.create({ udid: "127.0.0.1:5555", appId: "second" }),
    (error: unknown) => {
      const response = (
        error as { getResponse?: () => unknown }
      ).getResponse?.();
      return (
        typeof response === "object" &&
        response !== null &&
        (response as { code?: string }).code ===
          "display_session_capacity_exceeded"
      );
    },
  );
});

test("virtual displays require a synchronized enabled feature", () => {
  const features = new SidecarFeatureService();
  const service = new DisplaySessionService(
    {
      sessionTtlSeconds: 900,
      sessionMaxLifetimeSeconds: 3600,
      sessionMaxActive: 64,
    } as SidecarConfigService,
    features,
  );
  const main = service.create({ udid: "127.0.0.1:5555" });

  assert.throws(() => service.createVirtualSurface(main.id));
  features.apply({
    revision: 1,
    features: [
      { key: "feature.display-virtual", effective: true },
      { key: "feature.display-webrtc", effective: true },
    ],
  });
  assert.equal(service.createVirtualSurface(main.id).surfaceKind, "virtual");
});

test("display sessions keep only canonical capability labels", () => {
  const service = createService();
  const session = service.create({
    udid: "127.0.0.1:5555",
    capabilities: ["video", "control", "clipboard", "video"],
  });

  assert.deepEqual(session.capabilities, ["video", "control", "clipboard"]);
  assert.doesNotThrow(() =>
    service.assertCapability(service.get(session.id), "video"),
  );
  assert.doesNotThrow(() =>
    service.assertCapability(service.get(session.id), "control"),
  );
});

test("restricted sessions never disclose higher-capability virtual surfaces", () => {
  const service = createService();
  const full = service.create({
    udid: "device:5555",
    appId: "app",
    ownerUserId: "user",
    capabilities: ["video", "control", "clipboard"],
  });
  const stored = service.get(full.id);
  stored.surfaceKind = "virtual";
  stored.surfaceId = "virtual-test";
  const restricted = service.create({
    udid: "device:5555",
    appId: "app",
    ownerUserId: "user",
    capabilities: ["video"],
  });
  assert.equal(
    restricted.surfaces.some((surface) => surface.sessionId === full.id),
    false,
  );
  assert.equal(JSON.stringify(restricted).includes(full.id), false);
});

test("virtual display reuse cannot upgrade a restricted parent's capabilities", () => {
  const service = createService();
  const full = service.create({
    udid: "device:5555",
    appId: "app",
    ownerUserId: "user",
    capabilities: ["video", "control", "clipboard"],
  });
  const stored = service.get(full.id);
  stored.surfaceKind = "virtual";
  stored.surfaceId = "virtual-test";
  const restricted = service.create({
    udid: "device:5555",
    appId: "app",
    ownerUserId: "user",
    capabilities: ["video", "control"],
  });
  const features = (service as unknown as { features: SidecarFeatureService })
    .features;
  features.assertVirtualDisplayEnabled = () => undefined;
  assert.throws(
    () => service.createVirtualSurface(restricted.id),
    /capabilities/,
  );
});

test("a failing close listener neither escapes the heartbeat nor skips the others", (t) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const service = createService();
  const session = service.create({ udid: "127.0.0.1:5555" });
  const closed: string[] = [];
  service.onClosed(() => {
    throw new Error("webrtc stop failed");
  });
  service.onClosed((id) => closed.push(id));

  vi.advanceTimersByTime(900_001);
  assert.doesNotThrow(() => service.touch(session.id));
  assert.deepEqual(closed, [session.id]);
});

test("external devices open a second display only when the attachment supports it", () => {
  const appId = "4f8c8a8e-8c4b-4c55-9b0f-6a1d6f3f9a10";
  const attachmentId = "0d3a3b9e-5f41-4b2c-9a43-8e7c6d5f4a21";
  let virtualDisplays = false;
  const sessions = new DisplaySessionService(
    {
      externalAdbEnabled: true,
      sessionTtlSeconds: 900,
      sessionMaxLifetimeSeconds: 3600,
      sessionMaxActive: 8,
    } as SidecarConfigService,
    new SidecarFeatureService(),
    {
      requireVerified: () => ({ virtualDisplays }),
    } as never,
  );
  const target = {
    appId,
    ownerUserId: "owner",
    udid: attachmentId,
    runtimeId: attachmentId,
    capabilities: ["video", "control"],
  };
  const desktop = {
    ...target,
    surfaceId: "desktop",
    displayName: "DeX desktop",
    newDisplay: { width: 1920, height: 1080, dpi: 160 },
  };

  const phone = sessions.create(target);
  assert.equal(phone.surfaceId, "main");
  assert.equal(phone.newDisplay, undefined);
  assert.throws(
    () => sessions.create({ ...target, newDisplay: desktop.newDisplay }),
    /verified external main display/,
  );
  assert.throws(
    () => sessions.create(desktop),
    /cannot start a second display/,
  );

  virtualDisplays = true;
  assert.throws(
    () =>
      sessions.create({
        ...desktop,
        newDisplay: { width: 8000, height: 1080, dpi: 160 },
      }),
    /verified external main display/,
  );
  const dex = sessions.create(desktop);
  assert.equal(dex.surfaceId, "desktop");
  assert.equal(dex.surfaceKind, "main");
  assert.deepEqual(dex.newDisplay, desktop.newDisplay);
  assert.notEqual(dex.id, phone.id);
  assert.equal(sessions.create(desktop).id, dex.id);
  assert.equal(sessions.create(target).id, phone.id);
  assert.deepEqual(
    dex.surfaces.map((surface) => surface.id),
    ["desktop"],
  );
});

test("a second display with another desktop mode is another session", () => {
  const service = createService();
  const display = (desktopMode?: boolean) =>
    service.create({
      udid: "attachment",
      appId: "phone",
      surfaceId: "desktop",
      newDisplay: { width: 1920, height: 1080, dpi: 240, desktopMode },
    });
  const plain = display();
  assert.equal(display(false).id, plain.id);
  const desktop = display(true);
  assert.notEqual(desktop.id, plain.id);
  assert.equal(display(true).id, desktop.id);
});
