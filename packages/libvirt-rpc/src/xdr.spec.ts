import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { XdrDecodeError, XdrEncodeError, XdrReader, XdrWriter } from "./xdr";

const encode = (write: (writer: XdrWriter) => void): number[] => {
  const writer = new XdrWriter();
  write(writer);
  return [...writer.bytes()];
};

const reader = (bytes: number[]): XdrReader =>
  new XdrReader(Uint8Array.from(bytes));

describe("XDR int", () => {
  for (const value of [0x80000000, -0x80000001, 1.5, Number.NaN]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().int(value), XdrEncodeError);
    });
  }

  it("fails on truncated input", () => {
    assert.throws(() => reader([0, 0, 1]).int(), XdrDecodeError);
  });
});

describe("XDR unsigned int", () => {
  for (const value of [-1, 0x100000000, 2.5]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().uint(value), XdrEncodeError);
    });
  }
});

describe("XDR hyper", () => {
  for (const value of [0x8000000000000000n, -0x8000000000000001n]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().hyper(value), XdrEncodeError);
    });
  }
});

describe("XDR unsigned hyper", () => {
  for (const value of [-1n, 0x10000000000000000n]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().uhyper(value), XdrEncodeError);
    });
  }
});

describe("XDR float and double", () => {
  it("round-trips a double as IEEE double precision", () => {
    const bytes = [0x40, 0x09, 0x21, 0xfb, 0x54, 0x44, 0x2d, 0x18];
    assert.deepEqual(
      encode((writer) => writer.double(Math.PI)),
      bytes,
    );
    assert.equal(reader(bytes).double(), Math.PI);
  });
});

describe("XDR variable opaque", () => {
  it("rejects a declared length over the maximum", () => {
    assert.throws(
      () => reader([0, 0, 0, 5, 1, 2, 3, 4, 5, 0, 0, 0]).opaque(4),
      XdrDecodeError,
    );
  });
});

describe("XDR array length", () => {
  it("rejects a count whose elements cannot fit in the remaining input", () => {
    // Every XDR element takes at least four bytes.
    assert.throws(
      () => reader([0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0]).arrayLength(1000),
      XdrDecodeError,
    );
  });
});
