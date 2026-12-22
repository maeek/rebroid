import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  callsAnswered,
  connect,
  ConnectionClosedError,
  ErrorDomain,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  UnknownProcedureError,
} from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

const open = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "test:///default", keepalive: false });

/** Recorded sessions probed keepalive support during the handshake. */
const openRecorded = (daemon: ReplayDaemon): Promise<LibvirtClient> =>
  connect(daemon.duplex, { uri: "test:///default" });

const testDomainUuid = Buffer.from("6695eb01f6a4830479aa97f2502e193f", "hex");

describe("calls", () => {
  it("match out-of-order replies by serial and ignore unknown MESSAGE packets", async () => {
    const daemon = ReplayDaemon.fromFixture("overlapping-calls");
    const client = await open(daemon);

    const [hostname, type] = await Promise.all([
      client.connectGetHostname(),
      client.connectGetType(),
    ]);
    assert.deepEqual(hostname, { hostname: "host.example" });
    assert.deepEqual(type, { type: "TEST" });

    await client.close();
    await daemon.done();
  });

  it("list domains, look one up and read its XML", async () => {
    const daemon = ReplayDaemon.fromFixture("list-and-get");
    const client = await openRecorded(daemon);

    const { domains, ret } = await client.connectListAllDomains({
      needResults: 1,
      flags: 0,
    });
    assert.equal(ret, 1);
    assert.deepEqual(domains, [{ name: "test", uuid: testDomainUuid, id: 1 }]);
    const { dom } = await client.domainLookupByName({ name: "test" });
    const { xml } = await client.domainGetXmlDesc({ dom, flags: 0 });
    assert.match(xml, /^<domain type='test' id='1'>/);
    assert.match(xml, /<name>test<\/name>/);

    await client.close();
    await daemon.done();
  });

  it("reject with the daemon's error and every remote_error field", async () => {
    const daemon = ReplayDaemon.fromFixture("daemon-error");
    const client = await openRecorded(daemon);

    const error = await client.domainLookupByName({ name: "missing" }).then(
      () => assert.fail("lookup resolved"),
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof LibvirtError);
    assert.ok(!(error instanceof UnknownProcedureError));
    assert.deepEqual(
      {
        code: error.code,
        domain: error.domain,
        level: error.level,
        message: error.message,
        str1: error.str1,
        str2: error.str2,
        str3: error.str3,
        int1: error.int1,
        int2: error.int2,
        dom: error.dom,
        net: error.net,
      },
      {
        code: ErrorNumber.ERR_NO_DOMAIN,
        domain: ErrorDomain.TEST,
        level: 2,
        message: "Domain not found",
        str1: "Domain not found",
        str2: null,
        str3: null,
        int1: -1,
        int2: -1,
        dom: null,
        net: null,
      },
    );

    await client.close();
    await daemon.done();
  });

  it("report a procedure the daemon does not know as UnknownProcedureError", async () => {
    const daemon = ReplayDaemon.fromFixture("unknown-procedure");
    const client = await open(daemon);

    await assert.rejects(client.connectGetHostname(), (error: unknown) => {
      assert.ok(error instanceof UnknownProcedureError);
      assert.equal(error.code, ErrorNumber.ERR_RPC);
      assert.equal(error.domain, ErrorDomain.RPC);
      return true;
    });

    await client.close();
    await daemon.done();
  });

  it("recognises an unknown procedure whatever language the daemon translated the message to", async () => {
    const english = readFileSync(
      join(__dirname, "..", "fixtures", "unknown-procedure.fixture"),
      "utf8",
    );
    const hex = (text: string): string => Buffer.from(text).toString("hex");
    // Same length as the English text, so the XDR framing stays valid.
    const daemon = ReplayDaemon.fromText(
      english.replaceAll(
        hex("unknown procedure: 59"),
        hex("procedure inconnue 59"),
      ),
    );
    const client = await open(daemon);

    await assert.rejects(client.connectGetHostname(), (error: unknown) => {
      assert.ok(error instanceof UnknownProcedureError);
      assert.equal(error.message, "procedure inconnue 59");
      return true;
    });

    await client.close();
    await daemon.done();
  });

  it("reports another RPC error as a plain LibvirtError", async () => {
    const english = readFileSync(
      join(__dirname, "..", "fixtures", "unknown-procedure.fixture"),
      "utf8",
    );
    const hex = (text: string): string => Buffer.from(text).toString("hex");
    const daemon = ReplayDaemon.fromText(
      english.replaceAll(
        hex("unknown procedure: 59"),
        hex("client not authorized"),
      ),
    );
    const client = await open(daemon);

    await assert.rejects(client.connectGetHostname(), (error: unknown) => {
      assert.ok(error instanceof LibvirtError);
      assert.ok(!(error instanceof UnknownProcedureError));
      return true;
    });

    await client.close();
    await daemon.done();
  });

  it("stop waiting when aborted, drop the late reply and keep the connection usable", async () => {
    const daemon = ReplayDaemon.fromFixture("abort-late-reply");
    const client = await openRecorded(daemon);
    const controller = new AbortController();

    const aborted = client.domainLookupByName(
      { name: "test" },
      { signal: controller.signal },
    );
    await daemon.reached("sent");
    controller.abort();
    await assert.rejects(aborted, { name: "AbortError" });
    let answered = false;
    const waiting = callsAnswered(controller.signal).then(
      () => (answered = true),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(answered, false);
    daemon.resume();

    assert.deepEqual(await client.connectGetType(), { type: "TEST" });
    await waiting;
    await client.close();
    await daemon.done();
  });

  it("count as answered when their connection closes, and when none was started", async () => {
    const daemon = ReplayDaemon.fromFixture("abort-late-reply");
    const client = await openRecorded(daemon);
    const controller = new AbortController();
    await callsAnswered(controller.signal);

    const aborted = client.domainLookupByName(
      { name: "test" },
      { signal: controller.signal },
    );
    await daemon.reached("sent");
    controller.abort();
    await assert.rejects(aborted, { name: "AbortError" });
    const waiting = callsAnswered(controller.signal);
    daemon.duplex.destroy();

    await waiting;
    await callsAnswered(controller.signal);
  });

  it("reject at once with the signal's reason when already aborted, sending nothing", async () => {
    const daemon = ReplayDaemon.fromFixture("overlapping-calls");
    const client = await open(daemon);
    const reason = new Error("gave up");

    await assert.rejects(
      client.connectGetCapabilities({ signal: AbortSignal.abort(reason) }),
      (error) => error === reason,
    );

    // A stray write would not match the fixture's next frame.
    await Promise.all([client.connectGetHostname(), client.connectGetType()]);
    await client.close();
    await daemon.done();
  });

  it("reject arguments that do not fit their XDR type without sending them", async () => {
    const daemon = ReplayDaemon.fromFixture("overlapping-calls");
    const client = await open(daemon);

    await assert.rejects(
      client.connectListAllDomains({ needResults: 1, flags: -1 }),
      RangeError,
    );

    await Promise.all([client.connectGetHostname(), client.connectGetType()]);
    await client.close();
    await daemon.done();
  });

  it("fail every pending and later call with one ConnectionClosedError when the daemon goes away", async () => {
    const daemon = ReplayDaemon.fromFixture("connection-loss");
    const client = await open(daemon);

    const results = await Promise.allSettled([
      client.connectGetHostname(),
      client.connectGetType(),
    ]);

    const [first, second] = results.map((result) =>
      result.status === "rejected" ? result.reason : undefined,
    );
    assert.ok(first instanceof ConnectionClosedError);
    assert.equal(first.reason, "socket-closed");
    assert.equal(second, first);
    assert.equal(await client.closed, first);
    await assert.rejects(client.connectGetType(), (error) => error === first);
    await client.close();
    await daemon.done();
  });
});
