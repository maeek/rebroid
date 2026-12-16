import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import { ConnectionClosedError } from "../index";
import { createTestAuthority } from "../testing/certificates";
import { startDaemon, type TestDaemon } from "./daemon";

describe("TLS listener of libvirtd", () => {
  let daemon: TestDaemon;

  before(async () => {
    daemon = await startDaemon();
  });
  after(async () => {
    await daemon?.stop();
  });

  it("accepts a client certificate signed by the daemon's CA", async () => {
    const client = await daemon.connectTls(
      { ca: daemon.authority.cert, ...daemon.clientCertificate },
      { uri: "test:///default" },
    );
    const { domains } = await client.connectListAllDomains({
      needResults: 1,
      flags: 0,
    });
    assert.equal(domains.length, 1);
    await client.close();
  });

  it("is refused when the daemon does not trust the client certificate", async () => {
    const stranger = createTestAuthority("other CA").issue("stranger");
    const error = await daemon
      .connectTls(
        { ca: daemon.authority.cert, ...stranger },
        { uri: "test:///default" },
      )
      .then(
        () => assert.fail("connection accepted"),
        (reason: unknown) => reason,
      );
    assert.ok(error instanceof ConnectionClosedError, String(error));
  });
});
