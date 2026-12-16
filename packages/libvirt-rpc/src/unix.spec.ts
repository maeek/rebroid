import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { ConnectionClosedError, connectUnix } from "./index";
import { ReplayDaemon } from "./testing/fixture-replay";

describe("connectUnix", () => {
  let directory: string;

  before(() => {
    directory = mkdtempSync(join(tmpdir(), "libvirt-rpc-"));
  });
  after(() => rmSync(directory, { recursive: true, force: true }));

  it("runs the handshake over the socket at the given path", async () => {
    const daemon = ReplayDaemon.fromFixture("handshake-none");
    const path = join(directory, "libvirt-sock");
    const server: Server = createServer((socket) => {
      socket.pipe(daemon.duplex).pipe(socket);
    });
    await new Promise<void>((resolve) => server.listen(path, resolve));

    try {
      const client = await connectUnix(path, { uri: "test:///default" });
      assert.equal(client.libVersion, 12_005_000);
      await client.close();
      await daemon.done();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("rejects with the system error when the socket does not exist", async () => {
    await assert.rejects(
      connectUnix(join(directory, "missing-sock"), { uri: "test:///default" }),
      { code: "ENOENT" },
    );
  });

  describe("against a daemon that never answers", () => {
    let path: string;
    let server: Server;
    const sockets: Socket[] = [];

    before(async () => {
      path = join(directory, "silent-sock");
      server = createServer((socket) => sockets.push(socket));
      await new Promise<void>((resolve) => server.listen(path, resolve));
    });
    after(async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    });

    it("rejects with ConnectionClosedError when the timeout passes", async () => {
      await assert.rejects(
        connectUnix(path, { uri: "test:///default", timeout: 100 }),
        (error: unknown) => {
          assert.ok(error instanceof ConnectionClosedError);
          assert.equal((error.cause as Error).name, "TimeoutError");
          return true;
        },
      );
    });

    it("rejects with the signal's reason when aborted", async () => {
      const controller = new AbortController();
      const reason = new Error("stop");
      const connecting = connectUnix(path, {
        uri: "test:///default",
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(reason), 50);
      await assert.rejects(connecting, (error: unknown) => error === reason);
    });

    it("rejects an invalid timeout before connecting", async () => {
      for (const bad of [0, -1, Number.NaN]) {
        await assert.rejects(
          connectUnix(path, { uri: "test:///default", timeout: bad }),
          RangeError,
        );
      }
    });
  });
});
