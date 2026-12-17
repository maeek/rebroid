import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { RfbClient } from "./client";
import { decodePng } from "./test-support/png-decode";
import { createFakeRfbServer, type FakeRfbServer } from "./testing";

// Real QEMU captures (see fixtures/README.md): the server-to-client bytes of one
// connection per encoding, recorded by the console harness.
const directory = join(__dirname, "..", "fixtures", "qemu");
const description = existsSync(join(directory, "qemu.json"))
  ? (JSON.parse(readFileSync(join(directory, "qemu.json"), "utf8")) as {
      desktop: { width: number; height: number };
      region: { x: number; y: number; width: number; height: number };
      captures: Record<
        string,
        {
          messages: {
            offset: number;
            length: number;
            checkpoint: string | null;
          }[];
        }
      >;
    })
  : undefined;

const open: { close(): unknown }[] = [];
afterEach(async () => {
  for (const item of open.splice(0)) await item.close();
});

const cropRegion = (
  screen: { rgb: Buffer; width: number },
  region: { x: number; y: number; width: number; height: number },
) => {
  const rows: Buffer[] = [];
  for (let row = 0; row < region.height; row += 1) {
    const start = ((region.y + row) * screen.width + region.x) * 3;
    rows.push(screen.rgb.subarray(start, start + region.width * 3));
  }
  return Buffer.concat(rows);
};

describe(
  "recorded QEMU framebuffer updates",
  { skip: description === undefined },
  () => {
    for (const name of ["raw", "zlib", "zrle"]) {
      const capture = description?.captures[name];

      it(`${name}: the messages tile the recording exactly`, () => {
        const bytes = readFileSync(join(directory, `qemu-${name}.rfb`));
        let offset = 0;
        for (const message of capture?.messages ?? []) {
          assert.equal(message.offset, offset);
          offset += message.length;
        }
        assert.equal(offset, bytes.length);
      });

      it(`${name}: decodes to the region the guest showed`, async () => {
        if (!description) return;
        const server: FakeRfbServer = createFakeRfbServer({
          qemuLike: true,
          width: description.desktop.width,
          height: description.desktop.height,
        });
        const client = await RfbClient.connect(server.connect());
        open.push(client, server);
        await server.waitForClients();
        server.sendRaw(readFileSync(join(directory, `qemu-${name}.rfb`)));
        await client.settled({ quietMs: 100, timeoutMs: 10_000 });
        const screen = decodePng(await client.screenshot());
        assert.deepEqual(
          cropRegion(screen, description.region),
          readFileSync(join(directory, "qemu-region.rgb")),
        );
      });
    }
  },
);
