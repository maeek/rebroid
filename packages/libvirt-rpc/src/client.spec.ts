import { strict as assert } from "node:assert";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import { AuthenticationNotSupportedError, AuthType, connect } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

describe("connect", () => {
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

  describe("against a daemon that never answers", () => {
    const silentDuplex = () =>
      new Duplex({
        read() {},
        write(_chunk, _encoding, callback) {
          callback();
        },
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
  });
});
