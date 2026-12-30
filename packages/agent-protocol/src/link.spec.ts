import { strict as assert } from "node:assert";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import tls from "node:tls";
import { ORCHESTRATOR_NAME } from "./identity";
import {
  MAX_FEED_BYTES_PER_MINUTE,
  MAX_JOINS_PER_MINUTE,
  MIN_LINE_COST_BYTES,
} from "./limits";
import { pushFrame, startFrameAgent } from "./testing/frame-agent";
import {
  answerHello,
  type LinkWorld,
  duplex,
  read,
  startLinkWorld,
  until,
} from "./testing/link-world";
import { openIdleTunnel, openTunnel, serveTls } from "./testing/tunnel";
import { AgentLinkError, type AgentStatus } from "./types";
import { type Duplex, PassThrough } from "node:stream";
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
  before(async () => {
    world = await startLinkWorld();
  });
  after(() => world.close());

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

  it("tells an agent with a certificate why it is not let in", async () => {
    const { hostId, identity } = world.identity();
    const unaccepted = await world.rawAgent(identity);
    assert.equal(await unaccepted.refusal, "not-accepted");
    const { watch } = world.accept(hostId);

    const { publicKey, privateKey } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const otherKey = await world.rawAgent({
      certificate: issueAgentCertificate(world.authority, {
        hostId,
        publicKey,
      }),
      privateKey: privateKey
        .export({ type: "pkcs8", format: "pem" })
        .toString(),
    });
    assert.equal(await otherKey.refusal, "unknown-host");

    const newer = await world.rawAgent(identity);
    answerHello(newer, hello(randomUUID(), 2));
    assert.equal(await newer.refusal, "incompatible");
    assert.equal(watch.last, "incompatible");

    world.directory.hosts.delete(hostId);
    const unknown = await world.rawAgent(identity);
    assert.equal(await unknown.refusal, "unknown-host");
  });

  it("hears from an agent what it serves", async () => {
    for (const [sent, services] of [
      [{ services: ["libvirt", "engine"] }, ["libvirt", "engine"]],
      [{ services: [] }, []],
      [{}, ["libvirt"]],
    ] as const) {
      const { hostId, identity } = world.identity();
      const { watch } = world.accept(hostId);
      answerHello(await world.rawAgent(identity), { ...hello(), ...sent });
      const session = await watch.connected();
      assert.deepEqual(session.services, services);
    }
  });

  it("refuses an agent whose services are malformed", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    for (const services of [
      "libvirt",
      null,
      [1],
      [""],
      ["Engine"],
      ["-engine"],
      ["a".repeat(33)],
      Array(17).fill("engine"),
    ]) {
      const agent = await world.rawAgent(identity);
      answerHello(agent, { ...hello(), services });
      assert.equal(await agent.refusal, "incompatible", String(services));
    }
    assert.equal(watch.last, "incompatible");
  });

  it("takes the longest hello an agent can send", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const services = Array<string>(16).fill("a".repeat(32));
    answerHello(await world.rawAgent(identity), {
      ...hello(),
      version: "v".repeat(64),
      services,
    });
    assert.deepEqual((await watch.connected()).services, services);
  });

  // As an orchestrator from before there were services does with those.
  it("ignores what it does not know in a hello", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    answerHello(await world.rawAgent(identity), {
      ...hello(),
      later: ["anything", 1],
    });
    assert.equal((await watch.connected()).version, "v1");
  });

  it("hears from an agent which operations it knows", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const ping = read(() => "pong");
    world.agent(identity, {
      "test.ping": ping,
      "test.pong": { ...ping, revision: 3 },
    });
    assert.deepEqual(
      [...((await watch.connected()).operations ?? [])],
      [
        ["test.ping", 1],
        ["test.pong", 3],
      ],
    );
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

  it("ignores what it does not know in a description", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    answerHello(await world.rawAgent(identity), hello(), {
      operations: { "test.ping": 1 },
      later: ["anything"],
    });
    const { operations } = await watch.connected();
    assert.equal(operations?.get("test.ping"), 1);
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

  it("ends the session of an agent that pushes a stream", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const socket = await world.rawSocket(identity);
    startFrameAgent(socket, (streamId) => socket.write(pushFrame(streamId)));
    const session = await watch.connected();
    await assert.rejects(
      session.call("test.any", [], { deadlineMs: 5_000 }),
      (error) => error instanceof AgentLinkError && error.kind === "lost",
    );
    await until("the host is away", () => watch.last === "disconnected");
  });

  it("reports each state of a host once", async () => {
    const { hostId, identity } = world.identity();
    world.directory.hosts.set(hostId, { keyHash: null, token: null });
    const fresh = world.accept(hostId);
    assert.equal(fresh.watch.last, "connecting");
    await until("no agent", () => fresh.watch.last === "not-enrolled");
    fresh.release();

    const other = world.identity();
    const { watch, release } = world.accept(other.hostId);
    const agent = world.agent(other.identity, {}, "v9.9.9");
    const session = await watch.connected();
    assert.equal(session.version, "v9.9.9");
    assert.equal(session.address, "127.0.0.1");
    await agent.stop(0);
    await until("the agent left", () => watch.last === "disconnected");
    world.agent(other.identity);
    await watch.connected();
    release();
    await until("the agent was refused", () =>
      world.agentLog.has("not-accepted"),
    );
    assert.deepEqual(
      watch.heard.map(({ status }) => status),
      ["connecting", "connected", "disconnected", "connected"],
    );
    void identity;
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

  it("lets a side connection in only with its process's session", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const early = await world.rawAgent(identity, "streams");
    answerHello(early);
    assert.equal(await early.refusal, "no-calls");

    const instance = randomUUID();
    const calls = await world.rawAgent(identity);
    answerHello(calls, hello(instance));
    const session = await watch.connected();
    const copied = await world.rawAgent(identity, "streams");
    answerHello(copied, hello());
    assert.equal(await copied.refusal, "no-calls");

    const own = await world.rawAgent(identity, "streams");
    answerHello(own, hello(instance));
    own.session.on("stream", (stream, headers) => {
      if (headers[":path"] === "/v1/test.console") {
        stream.respond({ ":status": 200 });
      }
    });
    const console_ = await session.openDuplex("test.console", [], {
      deadlineMs: 1_000,
    });
    const lost = once(console_, "error");
    calls.session.destroy();
    await lost;
    assert.equal(await own.refusal, "closed");
    await until("the host is away", () => watch.last === "disconnected");
  });

  it("opens a console right after the agent connected", async () => {
    const { session } = await world.connectedHost({
      "test.console": duplex(() => new PassThrough()),
    });
    const opened = await session.openDuplex("test.console", [], {
      deadlineMs: 1_000,
    });
    opened.destroy();
  });

  it("replaces the session of the same process at once", async () => {
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId);
    const same = hello();
    const first = await world.rawAgent(identity);
    answerHello(first, same);
    const before = await watch.connected();
    const second = await world.rawAgent(identity);
    answerHello(second, same);
    await first.refusal;
    await until(
      "the new session took over",
      () => watch.session !== null && watch.session !== before,
    );
    assert.ok(!watch.heard.some(({ status }) => status === "disconnected"));
  });

  it("refuses a second agent with the same identity while the first answers", async () => {
    const { identity, watch, session } = await world.connectedHost();
    const clone = await world.rawAgent(identity);
    answerHello(clone);
    assert.equal(await clone.refusal, "duplicate");
    const last = watch.heard.at(-1) as Extract<
      AgentStatus,
      { status: "connected" }
    >;
    assert.equal(last.session, session);
    assert.equal(last.duplicate?.address, "127.0.0.1");
    assert.ok(Math.abs(Date.now() - last.duplicate.at.getTime()) < 5_000);
    assert.ok(world.refused.includes("duplicate"));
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
    for (let count = 0; count < MAX_JOINS_PER_MINUTE; count += 1) {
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

  it("counts a feed's bytes for the host and not for one connection", async () => {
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
    await pour();
    assert.equal(watch.last, "connected");
    const second = await pour();
    assert.equal(await second.refusal, "misbehaved");
    assert.equal(watch.last, "disconnected");
  });

  it("lets a second agent in when the first no longer answers", async () => {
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

  it("drops a connection that does not finish its handshake", async () => {
    const world = await startLinkWorld();
    const startedAt = performance.now();
    await once(await openIdleTunnel(world.port), "close");
    const waitedMs = performance.now() - startedAt;
    assert.ok(waitedMs > 9_000 && waitedMs < 12_000, `${waitedMs}`);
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
