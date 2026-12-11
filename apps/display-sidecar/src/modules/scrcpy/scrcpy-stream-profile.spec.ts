import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { listExternalScrcpyJars, scrcpyServerJar } from "./scrcpy-server-jar";
import { ScrcpyBootstrapSink } from "./scrcpy-bootstrap-sink";
import { ScrcpyService } from "./scrcpy.service";

const profile = {
  udid: "fixture",
  codec: "h264" as const,
  maxSize: 0,
  maxFps: 60,
  bitrate: 16_000_000,
  audio: false,
};

test("profile conflict preserves both active captures and settings can change after detach", (t) => {
  const service = new ScrcpyService(
    {} as never,
    { scrcpyVersion: "5.0.1" } as never,
  );
  service["diagnostics"].collectCompatibilityProbe = async () => null;
  service["runSource"] = () => new Promise<void>(() => undefined);
  t.after(() => service.onModuleDestroy());
  const attach = (sessionId: string, bitrate = profile.bitrate) =>
    service.attachStream(
      { ...profile, sessionId, bitrate, sink: new ScrcpyBootstrapSink() },
      "bootstrap",
    );

  const first = attach("first");
  const otherApp = attach("other");
  assert.notEqual(first.sourceAttemptId, otherApp.sourceAttemptId);
  assert.throws(
    () => attach("first", 2_000_000),
    /already streaming with different settings/,
  );
  const sameProfile = attach("first");
  assert.equal(sameProfile.sourceAttemptId, first.sourceAttemptId);
  assert.equal(attach("other").sourceAttemptId, otherApp.sourceAttemptId);
  first.detach();
  sameProfile.detach();
  assert.notEqual(
    attach("first", 2_000_000).sourceAttemptId,
    first.sourceAttemptId,
  );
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
