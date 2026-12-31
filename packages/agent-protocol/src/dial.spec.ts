import { describe, it, beforeAll, afterAll } from "vitest";
import { shortenTimers } from "../../../test/shorten-timers";
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";
import { Readable } from "node:stream";
import { enrolAgent } from "./enrol";
import {
  type LinkWorld,
  read,
  startLinkWorld,
  until,
  upload,
} from "./testing/link-world";
import { startProxy } from "./testing/tunnel";
import { createAuthority, issueServerCertificate, loadAuthority } from "./x509";

const never = new AbortController().signal;
const deadlineMs = 5_000;

describe("the way to Rebroid", () => {
  let world: LinkWorld;
  beforeAll(async () => {
    world = await startLinkWorld();
  });
  afterAll(() => world.close());

  /** Two proxies in a row, each with a certificate nobody trusts. */
  const throughProxies = async () => {
    const strange = () => {
      const { certificate, privateKeyPem } = createAuthority(new Date());
      return issueServerCertificate(loadAuthority(certificate, privateKeyPem));
    };
    const inner = await startProxy(strange(), { port: world.port, tls: false });
    const outer = await startProxy(strange(), inner);
    world.after(inner.close);
    world.after(outer.close);
    return `https://127.0.0.1:${outer.port}`;
  };

  it("enrols, calls and uploads through proxies that end TLS", async () => {
    const address = await throughProxies();
    const { watch } = world.accept("host-proxied");
    const identity = await enrolAgent(
      world.token("host-proxied", address),
      never,
    );
    assert.equal(identity.address, address);
    const body = randomBytes(8 * 1024 * 1024);
    let received: Buffer | undefined;
    world.agent(identity, {
      "test.ping": read(() => "pong"),
      "test.upload": upload(async (_args, stream) => {
        received = await buffer(stream);
      }),
    });
    const session = await watch.connected();
    const { result } = await session.call("test.ping", [], { deadlineMs });
    assert.equal(result, "pong");
    // In pieces larger than one message may be.
    const chunks = [body.subarray(0, 5_000_000), body.subarray(5_000_000)];
    await session.upload("test.upload", [], Readable.from(chunks), {});
    assert.ok(received?.equals(body));
  });

  it("says what an address that is not Rebroid answered", async () => {
    const other = createServer((_request, response) => {
      response.writeHead(502).end();
    });
    other.listen(0, "127.0.0.1");
    await once(other, "listening");
    world.after(() => other.close());
    const { port } = other.address() as AddressInfo;
    const token = world.token("host-lost", `http://127.0.0.1:${port}`);
    await assert.rejects(enrolAgent(token, never), /HTTP status 502/);
  });

  it("gives up on an address that never answers, and when it is told to", async () => {
    shortenTimers(10_000, 100);
    const silent = createTcpServer();
    silent.listen(0, "127.0.0.1");
    await once(silent, "listening");
    world.after(() => silent.close());
    const { port } = silent.address() as AddressInfo;
    const address = `http://127.0.0.1:${port}`;
    await assert.rejects(
      enrolAgent(world.token("host-silent", address), never),
      /timed out/,
    );
    const stopping = new AbortController();
    const enrolling = enrolAgent(
      world.token("host-silent", address),
      stopping.signal,
    );
    stopping.abort();
    await assert.rejects(enrolling, /cancelled/);
  });

  it("closes the connection on both ends", async () => {
    const { identity } = world.identity();
    const raw = await world.rawAgent(identity);
    const tunnelled = once(raw.socket, "close");
    raw.socket.destroy();
    await tunnelled;
    const { watch, running } = await world.connectedHost();
    await running.stop(0);
    await until("the host is away", () => watch.last === "disconnected");
  });
});
