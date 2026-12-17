import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Framebuffer } from "./framebuffer";

describe("Framebuffer", () => {
  it("copies overlapping areas as if the source were read first", () => {
    const framebuffer = new Framebuffer();
    framebuffer.resize(4, 1);
    for (let x = 0; x < 4; x += 1) framebuffer.setPixel(x, 0, x + 1, 0, 0);
    framebuffer.copy({ x: 0, y: 0, width: 3, height: 1 }, 1, 0);
    assert.deepEqual(
      [...framebuffer.data].filter((_, index) => index % 3 === 0),
      [1, 1, 2, 3],
    );
  });

  it("writes 4-byte BGRX pixels as RGB", () => {
    const framebuffer = new Framebuffer();
    framebuffer.resize(2, 1);
    framebuffer.writeBgrx(
      { x: 0, y: 0, width: 2, height: 1 },
      Buffer.from([3, 2, 1, 0, 6, 5, 4, 0]),
    );
    assert.deepEqual([...framebuffer.data], [1, 2, 3, 4, 5, 6]);
  });

  it("refuses sizes over its pixel limit and rectangles outside it", () => {
    const framebuffer = new Framebuffer(100);
    assert.throws(() => framebuffer.resize(11, 10), { code: "over_limit" });
    framebuffer.resize(10, 10);
    assert.throws(
      () => framebuffer.assertInside({ x: 5, y: 0, width: 6, height: 1 }),
      {
        code: "malformed",
      },
    );
  });
});
