import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { connectUnix } from "./index";

describe("connectUnix", () => {
  let directory: string;

  before(() => {
    directory = mkdtempSync(join(tmpdir(), "libvirt-rpc-"));
  });
  after(() => rmSync(directory, { recursive: true, force: true }));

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
