import { describe, it, beforeAll, afterAll } from "vitest";
import { shortenTimers } from "../../../test/shorten-timers";
import { strict as assert } from "node:assert";
import { once } from "node:events";
import tls from "node:tls";
import { createAgentKey, enrolAgent, EnrolmentError } from "./enrol";
import { createEnrolmentToken, readEnrolmentToken } from "./enrolment-token";
import { hostIdOf, ORCHESTRATOR_NAME, sha256 } from "./identity";
import {
  answerHello,
  type LinkWorld,
  read,
  startLinkWorld,
  until,
} from "./testing/link-world";
import { openTunnel, serveTls } from "./testing/tunnel";
import { createAuthority, issueServerCertificate, loadAuthority } from "./x509";

const MINUTE_MS = 60_000;
const never = new AbortController().signal;
const failsWith = (kind: EnrolmentError["kind"]) => (error: unknown) =>
  error instanceof EnrolmentError && error.kind === kind;

describe("enrolment", () => {
  let world: LinkWorld;
  beforeAll(async () => {
    world = await startLinkWorld();
  });
  afterAll(() => world.close());

  const pong = { "test.ping": read(() => "pong") };

  it("sends nothing to a server that is not the token's", async () => {
    const { certificate, privateKeyPem } = createAuthority(new Date());
    const strange = loadAuthority(certificate, privateKeyPem);
    const own = issueServerCertificate(strange);
    const heard: string[] = [];
    let connections = 0;
    const impostor = tls.createServer({
      key: own.privateKey,
      cert: own.certificate + strange.certificate,
      ALPNProtocols: ["rebroid-agent-enrol"],
    });
    impostor.on("connection", () => {
      connections += 1;
    });
    impostor.on("secureConnection", (socket) => {
      socket.on("error", () => undefined);
      socket.on("data", (chunk) => heard.push(String(chunk)));
    });
    const { address, close } = await serveTls(impostor);
    world.after(close);
    const token = world.token("host-imp", address);
    await assert.rejects(
      enrolAgent(token, never),
      failsWith("wrong-authority"),
    );
    assert.equal(connections, 1);
    assert.deepEqual(heard, []);
  });

  it("does not send the secret to a server that only shows the authority", async () => {
    const { certificate, privateKeyPem } = createAuthority(new Date());
    const strange = issueServerCertificate(
      loadAuthority(certificate, privateKeyPem),
    );
    const heard: string[] = [];
    const impostor = tls.createServer({
      key: strange.privateKey,
      cert: strange.certificate + world.authority.certificate,
      ALPNProtocols: ["rebroid-agent-enrol"],
    });
    impostor.on("tlsClientError", () => undefined);
    impostor.on("secureConnection", (socket) => {
      socket.on("error", () => undefined);
      socket.on("data", (chunk) => heard.push(String(chunk)));
    });
    const { address, close } = await serveTls(impostor);
    world.after(close);
    const token = world.token("host-imp2", address);
    await assert.rejects(enrolAgent(token, never));
    assert.deepEqual(heard, []);
  });

  it("refuses text that is not a token", async () => {
    for (const text of ["", "rbh1_", "rbh1_bm90IGpzb24", "rbh2_e30"]) {
      await assert.rejects(
        enrolAgent(text, never),
        failsWith("malformed-token"),
      );
    }
  });

  it("refuses an expired token and one another key used", async () => {
    const expired = world.token("host-late");
    world.directory.nowMs += 60 * MINUTE_MS;
    await assert.rejects(
      enrolAgent(expired, never),
      failsWith("invalid-token"),
    );
    const token = world.token("host-key");
    const key = createAgentKey();
    const first = await enrolAgent(token, never, key);
    await assert.rejects(enrolAgent(token, never), failsWith("invalid-token"));
    // The reply was lost, and the same agent asks again.
    const again = await enrolAgent(token, never, key);
    assert.equal(hostIdOf(again.certificate), "host-key");
    assert.equal(again.privateKey, first.privateKey);
  });

  it("voids a claim that is not used in time", async () => {
    const { watch } = world.accept("host-slow");
    const identity = await world.enrol("host-slow");
    world.directory.nowMs += 71 * MINUTE_MS;
    const late = await world.rawAgent(identity);
    assert.equal(await late.refusal, "unknown-host");
    assert.notEqual(watch.last, "connected");
  });

  it("ends a claim with the next token", async () => {
    world.accept("host-twice");
    const first = await world.enrol("host-twice");
    const second = await world.enrol("host-twice");
    const old = await world.rawAgent(first);
    assert.equal(await old.refusal, "unknown-host");
    const current = await world.rawAgent(second);
    answerHello(current);
    await until(
      "the second agent was accepted",
      () => !!world.directory.hosts.get("host-twice")?.keyHash,
    );
  });

  it("keeps the old agent connected until the new one takes over", async () => {
    const { hostId, watch, session, identity } =
      await world.connectedHost(pong);
    const token = world.token(hostId);
    world.link.refresh(hostId);
    const next = await enrolAgent(token, never);
    const { result } = await session.call("test.ping", [], {
      deadlineMs: 1_000,
    });
    assert.equal(result, "pong");
    assert.equal(watch.session, session);

    world.agent(next, pong);
    await until(
      "the new agent took over",
      () => watch.session !== null && watch.session !== session,
    );
    const old = await world.rawAgent(identity);
    assert.equal(await old.refusal, "unknown-host");
  });

  const keepsItsAgent = async (
    { hostId, watch, session }: Awaited<ReturnType<LinkWorld["connectedHost"]>>,
    keyHash: string | null | undefined,
  ) => {
    const record = world.directory.hosts.get(hostId);
    assert.ok(record?.token);
    assert.equal(record.keyHash, keyHash);
    assert.equal(watch.session, session);
    await session.call("test.ping", [], { deadlineMs: 1_000 });
  };

  it("leaves the host its agent when the new one speaks another protocol", async () => {
    const old = await world.connectedHost(pong);
    const { hostId, watch } = old;
    const keyHash = world.directory.hosts.get(hostId)?.keyHash;
    const next = await world.enrol(hostId);
    const agent = await world.rawAgent(next);
    answerHello(agent, { protocol: 2, version: "v9", instance: "x" });
    assert.equal(await agent.refusal, "incompatible");
    assert.ok(!watch.heard.some(({ status }) => status === "incompatible"));
    await keepsItsAgent(old, keyHash);
    assert.deepEqual(world.newAgentsRefused.at(-1), {
      hostId,
      reason: "incompatible",
    });
  });

  it("does not let an agent in whose token was replaced while it was checked", async () => {
    const { watch } = world.accept("host-race", () => {
      world.token("host-race");
      return Promise.resolve(null);
    });
    const late = await world.rawAgent(await world.enrol("host-race"));
    answerHello(late);
    assert.equal(await late.refusal, "unknown-host");
    assert.notEqual(watch.last, "connected");
  });

  it("closes an enrolment connection that sends no line, or no request", async () => {
    shortenTimers(5_000, 100);
    const connect = async () => {
      const socket = tls.connect({
        socket: await openTunnel(world.port),
        ca: world.authority.certificate,
        servername: ORCHESTRATOR_NAME,
        ALPNProtocols: ["rebroid-agent-enrol"],
      });
      socket.on("error", () => undefined);
      await once(socket, "secureConnect");
      return socket;
    };
    const garbled = await connect();
    garbled.write('{"secret":"x"}\n');
    assert.deepEqual(JSON.parse(String((await once(garbled, "data"))[0])), {
      error: "invalid-token",
    });
    const long = await connect();
    long.write("x".repeat(5_000));
    await once(long, "close");
    const silent = await connect();
    await once(silent, "close");
  });
});

describe("enrolment tokens", () => {
  it("carry the address, the fingerprint and a secret known by its hash", () => {
    const fingerprint = sha256("authority");
    const { token, secretHash } = createEnrolmentToken({
      address: "https://[fd00::1]:3443",
      fingerprint,
    });
    assert.match(token, /^rbh1_[\w-]+$/);
    const content = readEnrolmentToken(token);
    assert.equal(content?.address, "https://[fd00::1]:3443");
    assert.equal(content.fingerprint, fingerprint);
    assert.equal(sha256(content.secret), secretHash);
  });
});
