import { strict as assert } from "node:assert";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import {
  AuthenticationNotSupportedError,
  AuthType,
  connect,
  ConnectionClosedError,
} from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

describe("connect", () => {
  it("opens the URI without authentication, reads the library version and closes", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-none");

    const client = await connect(daemon.duplex, { uri: "test:///default" });
    assert.equal(client.libVersion, 12_005_000);
    await client.close();

    await daemon.done();
  });

  it("resolves closed with a local-close error that later calls reject with", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-none");
    const client = await connect(daemon.duplex, { uri: "test:///default" });

    await Promise.all([client.close(), client.close()]);

    const closed = await client.closed;
    assert.ok(closed instanceof ConnectionClosedError);
    assert.equal(closed.reason, "local-close");
    await assert.rejects(client.connectGetType(), (error) => error === closed);
    assert.ok(daemon.duplex.destroyed);
    await daemon.done();
  });

  it("authenticates through polkit and opens read-only", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-polkit");

    const client = await connect(daemon.duplex, {
      uri: "qemu:///system",
      readOnly: true,
      keepalive: false,
    });
    await client.close();

    await daemon.done();
  });

  it("rejects a daemon that offers only SASL and releases the transport", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-sasl");

    await assert.rejects(
      connect(daemon.duplex, { uri: "test:///default", keepalive: false }),
      (error: unknown) => {
        assert.ok(error instanceof AuthenticationNotSupportedError);
        assert.deepEqual(error.offered, [AuthType.SASL]);
        return true;
      },
    );
    await daemon.done();
    assert.ok(daemon.duplex.destroyed);
  });

  it("hides the calls connect() and close() own from the typed client", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-none");
    const client = await connect(daemon.duplex, { uri: "test:///default" });

    // @ts-expect-error opened by connect()
    void client.connectOpen;
    // @ts-expect-error probed by connect()
    void client.authList;
    // @ts-expect-error sent by close()
    void client.connectClose;
    // @ts-expect-error owned by the event subscriptions
    void client.connectDomainEventCallbackRegisterAny;
    // @ts-expect-error owned by the event subscriptions
    void client.connectNetworkEventDeregisterAny;

    await client.close();
    await daemon.done();
  });

  describe("against a daemon that never answers", () => {
    const silentDuplex = () =>
      new Duplex({
        read() {},
        write(_chunk, _encoding, callback) {
          callback();
        },
      });

    it("rejects with ConnectionClosedError and destroys the transport when the timeout passes", async () => {
      const duplex = silentDuplex();
      await assert.rejects(
        connect(duplex, { uri: "test:///default", timeout: 50 }),
        (error: unknown) => {
          assert.ok(error instanceof ConnectionClosedError);
          assert.equal((error.cause as Error).name, "TimeoutError");
          return true;
        },
      );
      assert.ok(duplex.destroyed);
    });

    it("rejects with the signal's reason when aborted", async () => {
      const duplex = silentDuplex();
      const controller = new AbortController();
      const reason = new Error("stop");
      const connecting = connect(duplex, {
        uri: "test:///default",
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(reason), 20);
      await assert.rejects(connecting, (error: unknown) => error === reason);
      assert.ok(duplex.destroyed);
    });

    it("rejects at once with an already aborted signal", async () => {
      const reason = new Error("stop");
      await assert.rejects(
        connect(silentDuplex(), {
          uri: "test:///default",
          signal: AbortSignal.abort(reason),
        }),
        (error: unknown) => error === reason,
      );
    });
  });
});
