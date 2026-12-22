import { strict as assert } from "node:assert";
import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, it } from "node:test";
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
import type { NewAgentProblem } from "./types";
import { createAuthority, issueServerCertificate, loadAuthority } from "./x509";

const MINUTE_MS = 60_000;
const never = new AbortController().signal;
const failsWith = (kind: EnrolmentError["kind"]) => (error: unknown) =>
  error instanceof EnrolmentError && error.kind === kind;

describe("enrolment", () => {
  let world: LinkWorld;
  before(async () => {
    world = await startLinkWorld();
  });
  after(() => world.close());

  const pong = { "test.ping": read(() => "pong") };

  it("gives an agent the identity its token was made for", async () => {
    const token = world.token("host-new");
    const { watch } = world.accept("host-new");
    const identity = await enrolAgent(token, never);
    assert.equal(hostIdOf(identity.certificate), "host-new");
    assert.equal(identity.ca, world.authority.certificate);
    assert.equal(identity.address, world.address);
    assert.equal(identity.tokenHash, sha256(token));
    assert.notEqual(watch.last, "connected");

    world.agent(identity, pong);
    const session = await watch.connected();
    const { result } = await session.call("test.ping", [], {
      deadlineMs: 1_000,
    });
    assert.equal(result, "pong");
    assert.equal(world.directory.hosts.get("host-new")?.token, null);
    await assert.rejects(enrolAgent(token, never), failsWith("invalid-token"));
  });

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
    world.after(() => impostor.close());
    impostor.on("connection", () => {
      connections += 1;
    });
    impostor.on("secureConnection", (socket) => {
      socket.on("error", () => undefined);
      socket.on("data", (chunk) => heard.push(String(chunk)));
    });
    impostor.listen(0, "127.0.0.1");
    await once(impostor, "listening");
    const address = impostor.address();
    assert.ok(address && typeof address === "object");
    const token = world.token("host-imp", `127.0.0.1:${address.port}`);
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
    world.after(() => impostor.close());
    impostor.on("tlsClientError", () => undefined);
    impostor.on("secureConnection", (socket) => {
      socket.on("error", () => undefined);
      socket.on("data", (chunk) => heard.push(String(chunk)));
    });
    impostor.listen(0, "127.0.0.1");
    await once(impostor, "listening");
    const address = impostor.address();
    assert.ok(address && typeof address === "object");
    const token = world.token("host-imp2", `127.0.0.1:${address.port}`);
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

  it("asks whether a new agent may take the host over, and keeps the old until then", async () => {
    let problem: NewAgentProblem | null = "other-host";
    const { hostId, identity } = world.identity();
    const { watch } = world.accept(hostId, async (session) => {
      await session.call("test.ping", [], { deadlineMs: 1_000 });
      return problem;
    });
    const running = world.agent(identity, pong);
    const old = {
      hostId,
      identity,
      watch,
      running,
      release: () => undefined,
      session: await watch.connected(),
    };
    const keyHash = world.directory.hosts.get(hostId)?.keyHash;
    const next = await world.enrol(hostId);
    const refused = world.agent(next, pong);
    await until("it was refused", () =>
      world.newAgentsRefused.some((refusal) => refusal.hostId === hostId),
    );
    assert.equal(world.newAgentsRefused.at(-1)?.reason, "other-host");
    await keepsItsAgent(old, keyHash);
    await refused.stop(0);

    problem = null;
    world.agent(next, pong);
    await until(
      "the new agent took over",
      () => watch.session !== null && watch.session !== old.session,
    );
    assert.equal(world.directory.hosts.get(hostId)?.token, null);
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
    const connect = async () => {
      const socket = tls.connect({
        host: "127.0.0.1",
        port: world.port,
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
    const startedAt = performance.now();
    await once(silent, "close");
    const waitedMs = performance.now() - startedAt;
    assert.ok(waitedMs > 4_500 && waitedMs < 6_000, `${waitedMs}`);
  });

  it("keeps the certificates' validity to the authority's", async () => {
    const identity = await world.enrol("host-dates");
    const agent = new X509Certificate(identity.certificate);
    const authority = new X509Certificate(identity.ca);
    assert.equal(agent.validTo, authority.validTo);
  });
});

describe("enrolment tokens", () => {
  it("carry the address, the fingerprint and a secret known by its hash", () => {
    const fingerprint = sha256("authority");
    const { token, secretHash } = createEnrolmentToken({
      address: "[fd00::1]:3444",
      fingerprint,
    });
    assert.match(token, /^rbh1_[\w-]+$/);
    const content = readEnrolmentToken(token);
    assert.equal(content?.address, "[fd00::1]:3444");
    assert.equal(content.fingerprint, fingerprint);
    assert.equal(sha256(content.secret), secretHash);
  });
});
