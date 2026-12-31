import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { encodePng } from "./png";
import { decodePng } from "./test-support/png-decode";

describe("encodePng", () => {
  it("writes a valid PNG whose pixels decode to the input", async () => {
    const rgb = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
    const png = decodePng(await encodePng(2, 2, rgb));
    assert.deepEqual(png.chunks, ["IHDR", "IDAT", "IEND"]);
    assert.equal(png.width, 2);
    assert.equal(png.height, 2);
    assert.deepEqual(png.rgb, rgb);
  });

  it("rejects an empty image and a size mismatch", async () => {
    await assert.rejects(encodePng(0, 1, Buffer.alloc(0)), RangeError);
    await assert.rejects(encodePng(2, 2, Buffer.alloc(11)), RangeError);
  });
});
