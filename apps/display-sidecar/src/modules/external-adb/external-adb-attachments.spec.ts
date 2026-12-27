import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createConnection, createServer, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { SidecarConfigService } from "../shared/sidecar-config.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import { parsePrimaryDisplaySize } from "./display-size";
import { ExternalAdbAttachments } from "./external-adb-attachments";
import { attachmentAdbHost } from "./attachment-adb-client";
import type { AdbDaemon, ExternalAdbDaemon } from "./external-adb-daemon";
import { openTcpAttachmentRelay } from "./tcp-attachment-relay";
import { checkTcpPort } from "./tcp-port-check";

test("falls back to the primary override or physical dimensions on older Android versions", () => {
  const physical = "Physical size: 1080x2400";
  const external = "Display id 2: DisplayInfo{real 1920 x 1080}";
  assert.deepEqual(
    parsePrimaryDisplaySize(
      [external, physical, "Override size: 720x1600"].join("\n"),
    ),
    { width: 720, height: 1600 },
  );
  assert.deepEqual(parsePrimaryDisplaySize(physical), {
    width: 1080,
    height: 2400,
  });
  assert.equal(parsePrimaryDisplaySize(external), undefined);
  assert.equal(parsePrimaryDisplaySize("Physical size: 0x2400"), undefined);
});

test("TCP reachability checks close the socket without sending ADB data", async () => {
  let bytesRead: number | undefined;
  const server = createServer((socket) => {
    socket.resume();
    socket.once("end", () => {
      bytesRead = socket.bytesRead;
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    assert.equal(
      await checkTcpPort(address.address, address.port),
      "reachable",
    );
  } finally {
    server.close();
    await once(server, "close");
  }
  assert.equal(bytesRead, 0);
  assert.equal(await checkTcpPort(address.address, address.port), "refused");
});

test("USB admission retires the selected transport after replacement or daemon loss", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rebroid-adb-test-"));
  const path = join(directory, "adb");
  let inventory =
    "phone-1\tunauthorized usb:1-2 transport_id:7\nother\tdevice usb:1-3 transport_id:8\n";
  const server = createServer((socket) => {
    socket.once("data", (chunk) => {
      const service = chunk.toString().slice(4);
      if (service.startsWith("host:transport-id:")) {
        socket.write("OKAY");
        socket.once("data", (shell) => {
          assert.match(
            shell.toString().slice(4),
            /^shell:cmd display get-displays.*; echo REBROID_DESKTOP_PROBE;/,
          );
          socket.end(
            "OKAYDisplay id 0: DisplayInfo{real 2400 x 1080}\nPhysical size: 1080x2400\n",
          );
        });
        return;
      }
      assert.equal(service, "host:devices-l");
      socket.end(
        `OKAY${Buffer.byteLength(inventory).toString(16).padStart(4, "0")}${inventory}`,
      );
    });
  }).listen(path);
  await once(server, "listening");
  const daemon = {
    socket: path,
    alive: true,
    relayPorts: new Set(),
  } as AdbDaemon;
  const config = {
    externalAdbEnabled: true,
    hasSharedSecret: true,
    sharedSecret: "usb-test",
    externalAdbTcpEndpoints: new Set(),
    externalAdbUsbPorts: new Set(["1-2"]),
  } as unknown as SidecarConfigService;
  const features = new SidecarFeatureService(config);
  features.apply({
    revision: 1,
    features: [
      { key: "feature.display-virtual", effective: false },
      { key: "feature.display-webrtc", effective: false },
      { key: "feature.external-devices", effective: true },
    ],
  });
  const attachments = new ExternalAdbAttachments(
    config,
    {
      open: () => Promise.resolve(daemon),
    } as ExternalAdbDaemon,
    features,
  );
  try {
    assert.deepEqual(await attachments.checkTcpEndpoint("192.168.1.20:5555"), {
      status: "not_allowed",
    });
    const candidates = await attachments.listCandidates();
    assert.equal(candidates.length, 1);
    const selector = attachments.resolveCandidate(
      candidates[0].candidateId,
    ).selector;
    assert.match(selector, /^[0-9a-f]{64}$/);
    const id = randomUUID();
    const verified: string[] = [];
    const unsubscribeVerified = attachments.onVerified((attachmentId) => {
      assert.ok(attachments.hasAttachment(attachmentId));
      verified.push(attachmentId);
    });
    const attempt = randomUUID();
    assert.equal(
      (await attachments.connect(id, attempt, "usb", selector)).state,
      "awaiting_android_approval",
    );
    await assert.rejects(attachments.verify(id, attempt, "physical"));
    assert.deepEqual(verified, []);
    inventory = inventory.replace("unauthorized", "device");
    const ready = await attachments.verify(id, attempt, "physical");
    assert.equal(ready.state, "ready");
    assert.deepEqual(ready.displaySize, { width: 2400, height: 1080 });
    // Phones without headless DeX keep the plain phone screen.
    assert.equal(ready.desktopMode, undefined);
    assert.equal(
      attachments.requireVerified(ready.attachmentId!, id).desktopMode,
      undefined,
    );
    // Without a device report the attachment offers no second display.
    assert.equal(ready.virtualDisplays, undefined);
    assert.equal(
      attachments.requireVerified(ready.attachmentId!, id).virtualDisplays,
      false,
    );
    assert.ok(ready.attachmentId);
    assert.deepEqual(verified, [ready.attachmentId]);
    const target = attachments.requireVerified(ready.attachmentId, id);
    assert.equal(target.transportId, "7");
    assert.throws(() =>
      attachments.requireVerified(ready.attachmentId!, randomUUID()),
    );
    const retired: string[] = [];
    const unsubscribe = attachments.onRetired((attachmentId) =>
      retired.push(attachmentId),
    );
    const client = createConnection(target.port, attachmentAdbHost);
    await once(client, "connect");
    const closed = once(client, "close");
    await assert.rejects(
      attachments.connect(randomUUID(), randomUUID(), "usb", selector),
    );
    inventory = inventory.replace("transport_id:7", "transport_id:9");
    const replaced = await attachments.inspect(id, attempt);
    assert.equal(replaced.failure, "transport_unavailable");
    assert.equal(replaced.attachmentId, null);
    assert.deepEqual(retired, [ready.attachmentId]);
    assert.ok(target.signal.aborted);
    await closed;
    unsubscribe();
    assert.throws(() => attachments.requireVerified(ready.attachmentId!));
    await assert.rejects(attachments.verify(id, attempt, "physical"));
    await assert.rejects(attachments.connect(id, attempt, "usb", selector));

    const nextAttempt = randomUUID();
    assert.equal(
      (await attachments.connect(id, nextAttempt, "usb", selector)).state,
      "awaiting_usb_replug",
    );
    await assert.rejects(attachments.verify(id, nextAttempt, "physical"));
    inventory = "other\tdevice usb:1-3 transport_id:8\n";
    assert.equal(
      (await attachments.inspect(id, nextAttempt)).state,
      "awaiting_usb_replug",
    );
    inventory += "phone-1\tdevice usb:1-2 transport_id:10\n";
    assert.equal(
      (await attachments.inspect(id, nextAttempt)).state,
      "awaiting_verification",
    );
    const reconnected = await attachments.verify(id, nextAttempt, "physical");
    assert.notEqual(reconnected.attachmentId, ready.attachmentId);
    assert.deepEqual(verified, [ready.attachmentId, reconnected.attachmentId]);
    assert.equal(attachments.hasAttachment(ready.attachmentId), false);
    unsubscribeVerified();
    daemon.alive = false;
    const lost = await attachments.inspect(id, nextAttempt);
    assert.equal(lost.attachmentId, null);
    assert.equal(lost.failure, "broker_unavailable");
    await attachments.detach(id, nextAttempt);
  } finally {
    attachments.onModuleDestroy();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a stale TCP reconnect cannot create a second upstream connection", async () => {
  let accepted = 0;
  let first: Socket | undefined;
  const peer = createServer((socket) => {
    accepted += 1;
    first = socket;
    socket.write("peer");
  }).listen(0, "127.0.0.1");
  await once(peer, "listening");
  const address = peer.address();
  assert.ok(address && typeof address !== "string");
  let resolveLoss!: () => void;
  const loss = new Promise<void>((resolve) => {
    resolveLoss = resolve;
  });
  const used = new Set<number>();
  const relay = await openTcpAttachmentRelay(
    "127.0.0.1",
    address.port,
    used,
    resolveLoss,
  );
  const port = Number(relay.endpoint.split(":")[1]);
  try {
    const client = createConnection({ port, host: "127.0.0.1" });
    await once(client, "data");
    first?.destroy();
    await loss;
    const stale = createConnection({ port, host: "127.0.0.1" });
    await once(stale, "close");
    assert.equal(accepted, 1);
  } finally {
    relay.close();
    await new Promise<void>((resolve) => peer.close(() => resolve()));
  }
});

test("the TCP relay sends small packets to both sides at once", async (t) => {
  const noDelay = t.mock.method(Socket.prototype, "setNoDelay");
  const peer = createServer((socket) => socket.pipe(socket)).listen(
    0,
    "127.0.0.1",
  );
  await once(peer, "listening");
  const address = peer.address();
  assert.ok(address && typeof address !== "string");
  const relay = await openTcpAttachmentRelay(
    "127.0.0.1",
    address.port,
    new Set(),
    () => undefined,
  );
  const port = Number(relay.endpoint.split(":")[1]);
  try {
    const client = createConnection({ port, host: "127.0.0.1" });
    client.write("ping");
    const [echo] = await once(client, "data");
    assert.equal(String(echo), "ping");
    assert.deepEqual(
      noDelay.mock.calls.map((call) => call.arguments),
      [[true], [true]],
    );
  } finally {
    relay.close();
    await new Promise<void>((resolve) => peer.close(() => resolve()));
  }
});

test("TCP phones require the notification code from the current transport before viewer admission", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date() });
  const directory = await mkdtemp(join(tmpdir(), "rebroid-phone-test-"));
  const path = join(directory, "adb");
  let serial = "";
  let pin = "";
  let deliveries = 0;
  let transportId = "10";
  const server = createServer((socket) => {
    socket.on("data", (chunk) => {
      const command = chunk.toString().slice(4);
      const reply = (value: string) =>
        socket.end(
          "OKAY" +
            Buffer.byteLength(value).toString(16).padStart(4, "0") +
            value,
        );
      if (command.startsWith("host:connect:")) {
        serial = command.slice("host:connect:".length);
        reply("connected");
      } else if (command.startsWith("host:disconnect:")) reply("disconnected");
      else if (command === "host:devices-l")
        reply(serial + " device transport_id:" + transportId + "\n");
      else if (command === "host:transport-id:" + transportId)
        socket.write("OKAY");
      else if (command.startsWith("shell:cmd notification post ")) {
        pin = command.match(/Enter ([0-9]{6}) in Rebroid/)![1];
        assert.ok(command.endsWith("&& echo REBROID_NOTIFICATION_SENT"));
        deliveries++;
        socket.end(
          deliveries === 2 ? "OKAYREBROID_NOTIFICATION_SENT\n" : "FAIL",
        );
      } else socket.end("FAIL");
    });
  }).listen(path);
  await once(server, "listening");
  const daemon = {
    socket: path,
    alive: true,
    relayPorts: new Set(),
  } as AdbDaemon;
  const endpoint = "192.0.2.31:41234";
  const config = {
    hasSharedSecret: true,
    externalAdbEnabled: true,
    externalAdbTcpEndpoints: new Set([endpoint]),
  } as unknown as SidecarConfigService;
  const features = new SidecarFeatureService(config);
  features.apply({
    revision: 1,
    features: [
      { key: "feature.display-virtual", effective: false },
      { key: "feature.display-webrtc", effective: false },
      { key: "feature.external-devices", effective: true },
    ],
  });
  const attachments = new ExternalAdbAttachments(
    config,
    { open: async () => daemon } as ExternalAdbDaemon,
    features,
  );
  const id = randomUUID();
  const attempt = randomUUID();
  const next = randomUUID();
  try {
    await attachments.connect(id, attempt, "tcp", endpoint);
    const snapshot = features.state();
    const advanceObserved = async (ms: number, currentAttempt = attempt) => {
      t.mock.timers.tick(ms);
      features.apply(snapshot);
      return attachments.inspect(id, currentAttempt);
    };
    // Keep observing the same phone while the operator finds the notification action.
    await advanceObserved(50_000);
    await advanceObserved(50_000);
    await assert.rejects(attachments.verify(id, attempt, "phone_code"));
    const deliveredPin = pin;
    assert.equal(
      (await advanceObserved(30_000)).state,
      "awaiting_verification",
    );
    const sent = await attachments.verify(id, attempt, "phone_code");
    assert.equal(pin, deliveredPin);
    assert.equal(sent.state, "awaiting_verification");
    assert.equal(sent.attachmentId, null);
    assert.match(pin, /^[0-9]{6}$/);
    await assert.rejects(
      attachments.verify(
        id,
        attempt,
        "phone_code",
        pin === "000000" ? "000001" : "000000",
      ),
    );
    const firstPin = pin;
    await assert.rejects(attachments.verify(id, attempt, "phone_code"));
    assert.equal(pin, firstPin);
    const ready = await attachments.verify(id, attempt, "phone_code", pin);
    assert.equal(ready.state, "ready");
    assert.equal(
      attachments.requireVerified(ready.attachmentId!, id).transportId,
      transportId,
    );
    // An observed attachment outlasts the first hour after verification.
    for (let elapsed = 0; elapsed < 62 * 60_000; elapsed += 50_000)
      assert.equal((await advanceObserved(50_000)).state, "ready");
    assert.equal(
      attachments.requireVerified(ready.attachmentId!, id).transportId,
      transportId,
    );
    transportId = "11";
    assert.equal((await attachments.inspect(id, attempt)).state, "offline");
    assert.throws(() => attachments.requireVerified(ready.attachmentId!, id));
    await assert.rejects(attachments.verify(id, attempt, "phone_code", pin));

    // A resend must not renew the original code deadline.
    await attachments.detach(id, attempt);
    await attachments.connect(id, next, "tcp", endpoint);
    await assert.rejects(attachments.verify(id, next, "phone_code"));
    await advanceObserved(50_000, next);
    await advanceObserved(50_000, next);
    await assert.rejects(attachments.verify(id, next, "phone_code"));
    assert.equal(
      (await advanceObserved(21_000, next)).failure,
      "attempt_expired",
    );
    await assert.rejects(attachments.verify(id, next, "phone_code", pin));
  } finally {
    await attachments.detach(id, attempt);
    await attachments.detach(id, next);
    attachments.onModuleDestroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { force: true, recursive: true });
  }
});

test("a remembered device skips verification only while it holds the matching secret", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rebroid-trust-test-"));
  const path = join(directory, "adb");
  let inventory = "phone-1\tdevice usb:1-2 transport_id:7\n";
  const files = new Map<string, string>();
  const server = createServer((socket) => {
    socket.on("data", (chunk) => {
      const command = chunk.toString().slice(4);
      if (command.startsWith("host:transport-id:")) {
        socket.write("OKAY");
        return;
      }
      if (command === "host:devices-l") {
        socket.end(
          `OKAY${Buffer.byteLength(inventory).toString(16).padStart(4, "0")}${inventory}`,
        );
        return;
      }
      const saved = command.match(
        /^shell:umask 077 && printf %s ([a-f0-9]{64}) > (\S+) && echo REBROID_TRUST_SAVED$/,
      );
      const read = command.match(/^shell:cat (\S+) 2>\/dev\/null$/);
      const removed = command.match(
        /^shell:rm -f (\S+) && echo REBROID_TRUST_REMOVED$/,
      );
      if (saved) {
        files.set(saved[2], saved[1]);
        socket.end("OKAYREBROID_TRUST_SAVED\n");
      } else if (read) socket.end(`OKAY${files.get(read[1]) ?? ""}`);
      else if (removed) {
        files.delete(removed[1]);
        socket.end("OKAYREBROID_TRUST_REMOVED\n");
      } else if (command.startsWith("shell:cmd display get-displays"))
        socket.end("OKAYPhysical size: 1080x2400\n");
      else socket.end("FAIL");
    });
  }).listen(path);
  await once(server, "listening");
  const daemon = {
    socket: path,
    alive: true,
    relayPorts: new Set(),
  } as AdbDaemon;
  const config = {
    externalAdbEnabled: true,
    hasSharedSecret: true,
    sharedSecret: "trust-test",
    externalAdbTcpEndpoints: new Set(),
    externalAdbUsbPorts: new Set(["1-2"]),
  } as unknown as SidecarConfigService;
  const features = new SidecarFeatureService(config);
  features.apply({
    revision: 1,
    features: [
      { key: "feature.display-virtual", effective: false },
      { key: "feature.display-webrtc", effective: false },
      { key: "feature.external-devices", effective: true },
    ],
  });
  const attachments = new ExternalAdbAttachments(
    config,
    { open: () => Promise.resolve(daemon) } as ExternalAdbDaemon,
    features,
  );
  const id = randomUUID();
  const attempts = [randomUUID(), randomUUID(), randomUUID()];
  try {
    const [candidate] = await attachments.listCandidates();
    const selector = attachments.resolveCandidate(
      candidate.candidateId,
    ).selector;
    const [first, second, third] = attempts;
    assert.equal(
      (await attachments.connect(id, first, "usb", selector)).state,
      "awaiting_usb_replug",
    );
    await assert.rejects(attachments.trust(id, first));
    await assert.rejects(
      attachments.verify(id, first, "trusted", undefined, "a".repeat(64)),
    );
    inventory = "";
    await attachments.inspect(id, first);
    inventory = "phone-1\tdevice usb:1-2 transport_id:8\n";
    await attachments.inspect(id, first);
    assert.equal(
      (await attachments.verify(id, first, "physical")).state,
      "ready",
    );
    const { digest } = await attachments.trust(id, first);
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.notEqual(files.get(`/data/local/tmp/rebroid-trust-${id}`), digest);
    await attachments.detach(id, first);

    // The replug that proves physical access is skipped for a remembered device.
    assert.equal(
      (await attachments.connect(id, second, "usb", selector)).state,
      "awaiting_usb_replug",
    );
    await assert.rejects(
      attachments.verify(id, second, "trusted", undefined, "b".repeat(64)),
    );
    const ready = await attachments.verify(
      id,
      second,
      "trusted",
      undefined,
      digest,
    );
    assert.equal(ready.state, "ready");
    assert.ok(attachments.requireVerified(ready.attachmentId!, id));
    assert.equal((await attachments.inspect(id, second)).state, "ready");
    assert.deepEqual(await attachments.untrust(id, second), { removed: true });
    await attachments.detach(id, second);

    await attachments.connect(id, third, "usb", selector);
    await assert.rejects(
      attachments.verify(id, third, "trusted", undefined, digest),
    );
  } finally {
    for (const attempt of attempts) await attachments.detach(id, attempt);
    attachments.onModuleDestroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});
