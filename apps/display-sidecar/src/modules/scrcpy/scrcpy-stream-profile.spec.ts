import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { listExternalScrcpyJars, scrcpyServerJar } from "./scrcpy-server-jar";
import { ScrcpyBootstrapSink } from "./scrcpy-bootstrap-sink";
import { ScrcpyService } from "./scrcpy.service";
import type { ScrcpyStreamOptions } from "./scrcpy.types";

const profile = {
  udid: "fixture",
  codec: "h264" as const,
  maxSize: 0,
  maxFps: 60,
  bitrate: 16_000_000,
  audio: false,
};

function createSharedService(t: TestContext) {
  const service = new ScrcpyService(
    {} as never,
    { scrcpyVersion: "5.0.1" } as never,
  );
  service["diagnostics"].collectCompatibilityProbe = async () => null;
  service["runSource"] = () => new Promise<void>(() => undefined);
  t.onTestFinished(() => service.onModuleDestroy());
  return service;
}

/** Attaches a viewer to the session "shared" and records how it was closed. */
function attachViewer(
  service: ScrcpyService,
  settings: Partial<ScrcpyStreamOptions> = {},
) {
  let closeCode: number | undefined;
  const sink = new ScrcpyBootstrapSink();
  sink.onClose((code) => (closeCode = code));
  const attachment = service.attachStream(
    { ...profile, sessionId: "shared", ...settings, sink },
    "bootstrap",
  );
  return { attachment, closeCode: () => closeCode };
}

test("a viewer with other settings joins the running capture and settings can change after detach", async (t) => {
  const service = createSharedService(t);
  const attach = (sessionId: string, settings: Partial<typeof profile> = {}) =>
    service.attachStream(
      { ...profile, sessionId, ...settings, sink: new ScrcpyBootstrapSink() },
      "bootstrap",
    );

  const first = attach("first");
  const otherApp = attach("other");
  assert.notEqual(first.sourceAttemptId, otherApp.sourceAttemptId);
  const running = { bitrate: profile.bitrate, audio: false };
  const joined = [{ bitrate: 2_000_000 }, { audio: true }].map((settings) =>
    attach("first", settings),
  );
  for (const viewer of joined) {
    assert.equal(viewer.sourceAttemptId, first.sourceAttemptId);
    assert.deepEqual(viewer.sharedProfile, running);
    viewer.detach();
  }
  const sameProfile = attach("first");
  assert.equal(sameProfile.sourceAttemptId, first.sourceAttemptId);
  assert.equal(sameProfile.sharedProfile, undefined);
  assert.equal(attach("other").sourceAttemptId, otherApp.sourceAttemptId);
  first.detach();

  // The last viewer reloads with a new bitrate; its old connection still closes.
  const changed = { ...profile, sessionId: "first", bitrate: 2_000_000 };
  setTimeout(() => sameProfile.detach(), 80);
  await service.awaitProfileChange(changed);
  const restarted = attach("first", { bitrate: 2_000_000 });
  assert.notEqual(restarted.sourceAttemptId, first.sourceAttemptId);
  assert.equal(restarted.sharedProfile, undefined);
});

test("a silent viewer joins a stream with sound at once and is told only what it gets", async (t) => {
  const service = createSharedService(t);
  attachViewer(service, { audio: true });
  const started = Date.now();
  await service.awaitProfileChange({ ...profile, sessionId: "shared" });
  assert.ok(Date.now() - started < 500);
  assert.equal(attachViewer(service).attachment.sharedProfile, undefined);
  assert.deepEqual(
    attachViewer(service, { bitrate: 2_000_000 }).attachment.sharedProfile,
    { bitrate: profile.bitrate, audio: false },
  );
});

test("a viewer left alone with another viewer's settings restarts the source with its own", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const service = createSharedService(t);
  const lingering = attachViewer(service);
  const reloaded = attachViewer(service, { bitrate: 2_000_000 });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  assert.ok(reloaded.attachment.sharedProfile);

  // A short drop of the viewer that chose the settings changes nothing.
  lingering.attachment.detach();
  await settle();
  vi.advanceTimersByTime(4_000);
  const returned = attachViewer(service);
  vi.advanceTimersByTime(10_000);
  assert.equal(reloaded.closeCode(), undefined);
  assert.equal(
    returned.attachment.sourceAttemptId,
    lingering.attachment.sourceAttemptId,
  );

  returned.attachment.detach();
  await settle();
  vi.advanceTimersByTime(5_000);
  assert.equal(reloaded.closeCode(), 1012);
  const restarted = attachViewer(service, { bitrate: 2_000_000 });
  assert.notEqual(
    restarted.attachment.sourceAttemptId,
    reloaded.attachment.sourceAttemptId,
  );
  assert.equal(restarted.attachment.sharedProfile, undefined);
});

test("a viewer that moved from bootstrap to media still holds its settings", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const service = createSharedService(t);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const owner = attachViewer(service);
  const joined = attachViewer(service, { bitrate: 2_000_000 });
  const { stream } = service["sources"].get("shared")!;
  stream.writeVideo({
    config: true,
    keyFrame: false,
    timestampUs: 0n,
    data: Buffer.from(
      "000000016742c032da0280b7fe5c050505020000000168ce06e2",
      "hex",
    ),
  });
  stream.writeVideo({
    config: false,
    keyFrame: true,
    timestampUs: 1n,
    data: Buffer.from("00000001658884", "hex"),
  });
  const bootstrap = await owner.attachment.awaitVideoBootstrap();
  const media = bootstrap.attachMedia(new ScrcpyBootstrapSink())!;
  owner.attachment.detach();
  await settle();
  vi.advanceTimersByTime(10_000);
  assert.equal(joined.closeCode(), undefined);
  media.detach();
  await settle();
  vi.advanceTimersByTime(5_000);
  assert.equal(joined.closeCode(), 1012);
});

test("a virtual display keeps its source when another viewer leaves", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const service = createSharedService(t);
  const newDisplay = { width: 1920, height: 1080, dpi: 160 };
  const first = attachViewer(service, { newDisplay });
  const second = attachViewer(service, { newDisplay, bitrate: 2_000_000 });
  first.attachment.detach();
  await new Promise((resolve) => setImmediate(resolve));
  vi.advanceTimersByTime(10_000);
  assert.equal(second.closeCode(), undefined);
});

test("failed uploads on the same device clean up their own capture files", async () => {
  const uploads: string[] = [];
  const removals: string[] = [];
  const service = new ScrcpyService(
    {
      ensureConnected: async () => undefined,
      pushFile: async (_udid: string, _local: string, remote: string) => {
        uploads.push(remote);
        throw new Error("upload interrupted");
      },
      shell: async (udid: string, [command, flag, path]: string[]) => {
        assert.equal(udid, profile.udid);
        assert.equal(command, "rm");
        assert.equal(flag, "-f");
        removals.push(path!);
      },
    } as never,
    { scrcpyVersion: "5.0.1", externalAdbEnabled: true } as never,
  );
  service["diagnostics"].collectCompatibilityProbe = async () => null;
  await Promise.all(
    ["first", "second"].map(async (sessionId) => {
      const sink = new ScrcpyBootstrapSink();
      const closed = new Promise<void>((resolve) =>
        sink.onClose(() => resolve()),
      );
      service.attachStream({ ...profile, sessionId, sink });
      await closed;
    }),
  );
  assert.equal(new Set(uploads).size, 2);
  assert.deepEqual(removals.sort(), uploads.sort());
});

test("a verified reconnect reclaims interrupted uploads after a broker restart", async () => {
  const brokerSecret = "fixture-secret";
  const config = {
    externalAdbEnabled: true,
    scrcpyVersion: "5.0.1",
    sharedSecret: brokerSecret,
  };
  const lost = randomUUID();
  let leftover = "";
  const firstBroker = new ScrcpyService(
    {
      ensureConnected: async () => undefined,
      pushFile: async (_id: string, _local: string, remote: string) => {
        leftover = remote;
        throw new Error("transport lost during push");
      },
      shell: async () => {
        throw new Error("attachment retired");
      },
    } as never,
    config as never,
  );
  firstBroker["diagnostics"].collectCompatibilityProbe = async () => null;
  const sink = new ScrcpyBootstrapSink();
  const closed = new Promise<void>((resolve) => sink.onClose(() => resolve()));
  firstBroker.attachStream({ ...profile, udid: lost, sessionId: "lost", sink });
  await closed;
  assert.ok(leftover);
  firstBroker.onModuleDestroy();

  const current = randomUUID();
  const survivor = randomUUID();
  const keep = [
    scrcpyServerJar(current, brokerSecret),
    scrcpyServerJar(survivor, brokerSecret),
    scrcpyServerJar(lost, "another broker"),
    scrcpyServerJar(lost),
    leftover.replace(lost, randomUUID()),
    leftover + ";echo",
    "/data/local/tmp/rebroid-scrcpy-server.jar",
  ];
  const files = new Set([leftover, ...keep]);
  let offline = true;
  const commands: string[][] = [];
  const broker = new ScrcpyService(
    {
      shell: async (target: string, args: string[]) => {
        assert.equal(target, current);
        commands.push(args);
        if (args[0] === listExternalScrcpyJars)
          return { stdout: [...files].join("\n") };
        if (offline) throw new Error("disconnected again");
        for (const path of args.slice(2)) files.delete(path);
        return { stdout: "" };
      },
    } as never,
    config as never,
  );
  const isAttached = (owner: string) => owner === current || owner === survivor;
  await broker.recoverExternalUploads(current, isAttached);
  assert.ok(files.has(leftover));
  offline = false;
  await broker.recoverExternalUploads(current, isAttached);
  await broker.recoverExternalUploads(current, isAttached);
  assert.deepEqual([...files], keep);
  assert.deepEqual(
    commands.filter(([cmd]) => cmd === "rm"),
    [
      ["rm", "-f", leftover],
      ["rm", "-f", leftover],
    ],
  );
});
