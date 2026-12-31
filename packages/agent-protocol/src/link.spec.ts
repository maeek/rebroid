import { describe, it, beforeAll, afterAll, vi } from "vitest";
import { shortenTimers } from "../../../test/shorten-timers";
import { strict as assert } from "node:assert";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import tls from "node:tls";
import { ORCHESTRATOR_NAME } from "./identity";
import {
  MAX_FEED_BYTES_PER_MINUTE,
  MAX_JOINS_PER_MINUTE,
  MIN_LINE_COST_BYTES,
} from "./limits";
import { MinuteLimit } from "./minute-limit";
import {
  answerHello,
  type LinkWorld,
  read,
  startLinkWorld,
  until,
} from "./testing/link-world";
import { openIdleTunnel, openTunnel, serveTls } from "./testing/tunnel";
import { type Duplex } from "node:stream";
import {
  createAuthority,
  issueAgentCertificate,
  issueServerCertificate,
  loadAuthority,
} from "./x509";

const hello = (instance = randomUUID(), protocol = 1) => ({
  protocol,
  version: "v1",
  instance,
});

describe("the agent link", () => {
  let world: LinkWorld;
  beforeAll(async () => {
    world = await startLinkWorld();
  });
  afterAll(() => world.close());

  const otherAuthority = () => {
    const { certificate, privateKeyPem } = createAuthority(new Date());
    return loadAuthority(certificate, privateKeyPem);
  };

  it("drops connections that do not prove a host's identity", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const { publicKey, privateKey } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const strange = otherAuthority();
    const real = Buffer.from(
      identity.certificate.replaceAll(/-----[A-Z ]+-----|\n/g, ""),
      "base64",
    );
    // The last byte belongs to the signature.
    real[real.length - 1] = (real.at(-1) ?? 0) ^ 1;
    const forged = `-----BEGIN CERTIFICATE-----\n${real.toString("base64")}\n-----END CERTIFICATE-----\n`;
    const server = issueServerCertificate(world.authority);
    const refused = {
      "no certificate": null,
      "another authority": {
        certificate: issueAgentCertificate(strange, { hostId, publicKey }),
        privateKey: pem,
      },
      "a forged signature": { ...identity, certificate: forged },
      "a certificate that names no host": server,
    };
    for (const [name, credentials] of Object.entries(refused)) {
      const raw = await world.rawAgent(credentials);
      assert.equal(await raw.refusal, "closed", name);
    }
    const nameless = await world.rawAgent(identity, "calls", []);
    assert.equal(await nameless.refusal, "closed");
    await assert.rejects(world.rawAgent(identity, "calls", ["h2"]));
    assert.ok(!watch.heard.some(({ status }) => status === "connected"));
  });

  it("logs the version of an agent it cannot work with", async () => {
    const { hostId, identity } = world.identity();
    world.accept(hostId);
    const newer = await world.rawAgent(identity);
    answerHello(newer, { ...hello(randomUUID(), 2), version: "v9.8.7" });
    assert.equal(await newer.refusal, "incompatible");
    assert.ok(world.linkLog.has('"version":"v9.8.7","protocol":2'));
  });

  it("does not take an agent's certificate for the orchestrator's", async () => {
    const { identity } = world.identity();
    const impostor = tls.createServer({
      key: identity.privateKey,
      cert: identity.certificate + world.authority.certificate,
      ALPNProtocols: ["rebroid-agent-calls"],
    });
    impostor.on("tlsClientError", () => undefined);
    const { address, close } = await serveTls(impostor);
    world.after(close);
    let served = false;
    impostor.on("secureConnection", () => {
      served = true;
    });
    world.agent({ ...identity, address });
    await until("the agent refused the impostor", () =>
      world.agentLog.has("unsuitable certificate purpose"),
    );
    assert.equal(served, false);
  });

  it("closes a session as soon as the host's record names another key", async () => {
    const { hostId, watch } = await world.connectedHost();
    world.directory.hosts.delete(hostId);
    world.link.refresh(hostId);
    await until("the host has no agent", () => watch.last === "not-enrolled");
  });

  it("lets agents in while idle connections pile up", async () => {
    const idle: Duplex[] = [];
    // One by one: the system itself resets some connections of a burst.
    while (idle.length < 264) {
      idle.push(await openIdleTunnel(world.port));
    }
    await until(
      "the oldest were closed",
      () => idle.filter((socket) => socket.destroyed).length >= 8,
    );
    const { session } = await world.connectedHost({
      "test.ping": read(() => "pong"),
    });
    assert.equal(
      (await session.call("test.ping", [], { deadlineMs: 1_000 })).result,
      "pong",
    );
    assert.ok(idle.filter((socket) => !socket.destroyed).length >= 250);
    for (const socket of idle) socket.destroy();
  });

  it("cuts off a hello that is no hello before it reads it all", async () => {
    const { hostId, identity } = world.identity();
    world.accept(hostId);
    const large = await world.rawAgent(identity);
    answerHello(large, { ...hello(), padding: "x".repeat(2_000) });
    assert.equal(await large.refusal, "misbehaved");
    // Without an answer to hello: it is refused before it is asked.
    const next = await world.rawAgent(identity);
    assert.equal(await next.refusal, "misbehaved");
  });

  it("limits how often a host's agent may connect", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const start = world.now();
    world.setNow(start);
    // Each connection counts as half of what a minute allows.
    const { take } = MinuteLimit.prototype;
    vi.spyOn(MinuteLimit.prototype, "take").mockImplementation(function (
      this: MinuteLimit,
      amount,
    ) {
      return take.call(this, (amount * MAX_JOINS_PER_MINUTE) / 2);
    });
    for (let count = 0; count < 2; count += 1) {
      const agent = await world.rawAgent(identity, "streams");
      answerHello(agent);
      assert.equal(await agent.refusal, "no-calls");
    }
    const extra = await world.rawAgent(identity);
    answerHello(extra);
    assert.equal(await extra.refusal, "misbehaved");
    world.setNow(start + 61_000);
    answerHello(await world.rawAgent(identity));
    await watch.connected();
  });

  it("closes the oldest of too many connections that do not say hello", async () => {
    const { hostId, identity } = world.identity();
    world.accept(hostId);
    const oldest = await world.rawAgent(identity);
    const others = [];
    while (others.length < 5) others.push(await world.rawAgent(identity));
    assert.ok(!oldest.session.destroyed);
    others.push(await world.rawAgent(identity));
    await until("it was closed", () => oldest.session.destroyed, 2_000);
    assert.ok(others.every(({ session }) => !session.destroyed));
  });

  it("counts a feed's bytes for the host, and keeps its agent out for a minute", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const same = hello();
    // Three quarters of what a minute allows, on each connection.
    const lines = "{}\n".repeat(
      (MAX_FEED_BYTES_PER_MINUTE * 0.75) / MIN_LINE_COST_BYTES,
    );
    const pour = async () => {
      const before = watch.session;
      const agent = await world.rawAgent(identity);
      answerHello(agent, same);
      agent.session.on("stream", (stream, headers) => {
        if (headers[":path"] !== "/v1/test.feed") return;
        stream.respond({ ":status": 200, "rebroid-now": String(Date.now()) });
        stream.end(lines);
      });
      await until(
        "the connection was let in",
        () => watch.session !== null && watch.session !== before,
      );
      await new Promise<void>((resolve) => {
        watch.session?.watch("test.feed", {
          frame: () => undefined,
          closed: () => resolve(),
        });
      });
      return agent;
    };
    const start = world.now();
    world.setNow(start);
    await pour();
    assert.equal(watch.last, "connected");
    const second = await pour();
    assert.equal(await second.refusal, "misbehaved");
    assert.equal(watch.last, "disconnected");
    world.setNow(start + 59_000);
    const early = await world.rawAgent(identity);
    assert.equal(await early.refusal, "misbehaved");
    world.setNow(start + 61_000);
    answerHello(await world.rawAgent(identity));
    await watch.connected();
  });

  it("lets an agent in that does not say what it knows", async () => {
    const descriptions = {
      "from before the question": undefined,
      "without operations": {},
      "a list": { operations: ["test.ping"] },
      "no name": { operations: { "../ping": 1 } },
      "no revision": { operations: { "test.ping": "1" } },
    };
    for (const [name, description] of Object.entries(descriptions)) {
      const { hostId, identity } = world.identity();
      const { watch } = world.accept(hostId);
      answerHello(await world.rawAgent(identity), hello(), description);
      assert.equal((await watch.connected()).operations, null, name);
    }
  });

  it("refuses an agent whose services are malformed", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    for (const services of [["-engine"], Array(17).fill("engine")]) {
      const agent = await world.rawAgent(identity);
      answerHello(agent, { ...hello(), services });
      assert.equal(await agent.refusal, "incompatible");
    }
    const heard = watch.heard.filter(({ status }) => status === "incompatible");
    assert.equal(heard.length, 1);
  });

  it("lets a side connection in only from the process that is connected", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    answerHello(await world.rawAgent(identity));
    await watch.connected();
    const copied = await world.rawAgent(identity, "streams");
    answerHello(copied);
    assert.equal(await copied.refusal, "no-calls");
  });

  it("lets a second agent in when the first no longer answers", async () => {
    shortenTimers(5_000, 200);
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const first = await world.rawAgent(identity);
    answerHello(first);
    const before = await watch.connected();
    first.socket.pause();
    // HTTP/2 took the socket over, so only its session can be kept from reading.
    const handle = (
      first.socket as unknown as { _handle: { readStop(): void } }
    )._handle;
    handle.readStop();
    const second = await world.rawAgent(identity);
    answerHello(second);
    await until(
      "the second agent took over",
      () => watch.session !== null && watch.session !== before,
    );
  });
});

describe("the listener", () => {
  it("drops connections once it is closed", async () => {
    const world = await startLinkWorld();
    const idle = await openIdleTunnel(world.port);
    const dropped = once(idle, "close");
    await world.link.close();
    await dropped;
    await once(await openIdleTunnel(world.port), "close");
    await world.close();
  });

  it("gives no session tickets that skip a handshake", async () => {
    const world = await startLinkWorld();
    const { identity } = world.identity();
    const sessions: Buffer[] = [];
    const dial = async (session?: Buffer) =>
      tls.connect({
        socket: await openTunnel(world.port),
        ca: identity.ca,
        servername: ORCHESTRATOR_NAME,
        ALPNProtocols: ["rebroid-agent-enrol"],
        ...(session ? { session } : {}),
      });
    const first = await dial();
    first.on("session", (session: Buffer) => sessions.push(session));
    await once(first, "secureConnect");
    await delay(50);
    const second = await dial(sessions[0]);
    await once(second, "secureConnect");
    assert.equal(second.isSessionReused(), false);
    first.destroy();
    second.destroy();
    await world.close();
  });
});
