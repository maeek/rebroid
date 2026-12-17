import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { constants, createDeflate } from "node:zlib";
import { RfbProtocolError } from "./errors";
import { PersistentInflater } from "./inflater";

/** A deflater whose output is cut after each call, like a server's stream. */
const makeDeflater = () => {
  const stream = createDeflate();
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  return (data: Buffer) =>
    new Promise<Buffer>((resolve) => {
      stream.write(data);
      stream.flush(constants.Z_SYNC_FLUSH, () =>
        resolve(Buffer.concat(chunks.splice(0))),
      );
    });
};

describe("PersistentInflater", () => {
  it("carries the zlib dictionary from one chunk to the next", async () => {
    const deflate = makeDeflater();
    const inflater = new PersistentInflater();
    const text = Buffer.from("the same words, the same words, again");
    const first = await deflate(text);
    const second = await deflate(text);
    // The second chunk back-references the first: it is not a stream of its own.
    assert.ok(second.length < first.length);
    assert.deepEqual(await inflater.inflate(first, 1000), text);
    assert.deepEqual(await inflater.inflate(second, 1000), text);
    inflater.close();
  });

  it("rejects output past the limit with over_limit (decompression bomb)", async () => {
    const deflate = makeDeflater();
    const inflater = new PersistentInflater();
    const bomb = await deflate(Buffer.alloc(64 * 1024 * 1024));
    assert.ok(bomb.length < 100 * 1024);
    await assert.rejects(inflater.inflate(bomb, 1024), (error) => {
      assert.ok(error instanceof RfbProtocolError);
      assert.equal(error.code, "over_limit");
      return true;
    });
    await assert.rejects(inflater.inflate(Buffer.from([1]), 10));
  });

  it("rejects bytes that are not zlib data", async () => {
    const inflater = new PersistentInflater();
    await assert.rejects(
      inflater.inflate(Buffer.from("not zlib at all"), 100),
      (error) =>
        error instanceof RfbProtocolError && error.code === "malformed",
    );
  });
});
