import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  connect,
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

describe("calls", () => {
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
});
