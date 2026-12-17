import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { encodePng } from "./png";
import { decodePng } from "./test-support/png-decode";

const fixture = (name: string) =>
  readFileSync(join(__dirname, "..", "fixtures", name));

describe("encodePng", () => {
  it("writes a valid PNG whose pixels decode to the input", async () => {
    const rgb = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
    const png = decodePng(await encodePng(2, 2, rgb));
    assert.deepEqual(png.chunks, ["IHDR", "IDAT", "IEND"]);
    assert.equal(png.width, 2);
    assert.equal(png.height, 2);
    assert.deepEqual(png.rgb, rgb);
  });

  it("matches the golden image from the independent generator", async () => {
    const rgb = fixture("zrle.rgb");
    const golden = decodePng(fixture("golden.png"));
    const ours = decodePng(await encodePng(150, 100, rgb));
    assert.equal(golden.width, 150);
    assert.equal(ours.width, golden.width);
    assert.equal(ours.height, golden.height);
    assert.deepEqual(ours.rgb, golden.rgb);
    assert.deepEqual(ours.rgb, rgb);
  });

  it("rejects an empty image and a size mismatch", async () => {
    await assert.rejects(encodePng(0, 1, Buffer.alloc(0)), RangeError);
    await assert.rejects(encodePng(2, 2, Buffer.alloc(11)), RangeError);
  });
});
