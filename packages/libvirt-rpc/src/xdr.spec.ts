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
  for (const [value, bytes] of [
    [-2, [0xff, 0xff, 0xff, 0xfe]],
    [0x7fffffff, [0x7f, 0xff, 0xff, 0xff]],
    [-0x80000000, [0x80, 0x00, 0x00, 0x00]],
  ] as const) {
    it(`round-trips ${value}`, () => {
      assert.deepEqual(
        encode((writer) => writer.int(value)),
        bytes,
      );
      const input = reader([...bytes]);
      assert.equal(input.int(), value);
      input.done();
    });
  }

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
  for (const [value, bytes] of [
    [0, [0, 0, 0, 0]],
    [0xffffffff, [0xff, 0xff, 0xff, 0xff]],
    [0x80000000, [0x80, 0, 0, 0]],
  ] as const) {
    it(`round-trips ${value}`, () => {
      assert.deepEqual(
        encode((writer) => writer.uint(value)),
        bytes,
      );
      assert.equal(reader([...bytes]).uint(), value);
    });
  }

  for (const value of [-1, 0x100000000, 2.5]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().uint(value), XdrEncodeError);
    });
  }

  it("fails on truncated input", () => {
    assert.throws(() => reader([0xff]).uint(), XdrDecodeError);
  });
});

describe("XDR hyper", () => {
  for (const [value, bytes] of [
    [-1n, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]],
    [0x7fffffffffffffffn, [0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]],
    [-0x8000000000000000n, [0x80, 0, 0, 0, 0, 0, 0, 0]],
    [0x0102030405060708n, [1, 2, 3, 4, 5, 6, 7, 8]],
  ] as const) {
    it(`round-trips ${value}`, () => {
      assert.deepEqual(
        encode((writer) => writer.hyper(value)),
        bytes,
      );
      assert.equal(reader([...bytes]).hyper(), value);
    });
  }

  for (const value of [0x8000000000000000n, -0x8000000000000001n]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().hyper(value), XdrEncodeError);
    });
  }

  it("fails on truncated input", () => {
    assert.throws(() => reader([0, 0, 0, 0, 0, 0, 0]).hyper(), XdrDecodeError);
  });
});

describe("XDR unsigned hyper", () => {
  for (const [value, bytes] of [
    [0n, [0, 0, 0, 0, 0, 0, 0, 0]],
    [0xffffffffffffffffn, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]],
    [0x8000000000000000n, [0x80, 0, 0, 0, 0, 0, 0, 0]],
  ] as const) {
    it(`round-trips ${value}`, () => {
      assert.deepEqual(
        encode((writer) => writer.uhyper(value)),
        bytes,
      );
      assert.equal(reader([...bytes]).uhyper(), value);
    });
  }

  for (const value of [-1n, 0x10000000000000000n]) {
    it(`refuses to encode ${value}`, () => {
      assert.throws(() => new XdrWriter().uhyper(value), XdrEncodeError);
    });
  }

  it("fails on truncated input", () => {
    assert.throws(() => reader([0, 0, 0, 0]).uhyper(), XdrDecodeError);
  });
});

describe("XDR float and double", () => {
  it("round-trips a float as IEEE single precision", () => {
    assert.deepEqual(
      encode((writer) => writer.float(-1.5)),
      [0xbf, 0xc0, 0, 0],
    );
    assert.equal(reader([0xbf, 0xc0, 0, 0]).float(), -1.5);
  });

  it("round-trips a double as IEEE double precision", () => {
    const bytes = [0x40, 0x09, 0x21, 0xfb, 0x54, 0x44, 0x2d, 0x18];
    assert.deepEqual(
      encode((writer) => writer.double(Math.PI)),
      bytes,
    );
    assert.equal(reader(bytes).double(), Math.PI);
  });

  it("fails on truncated input", () => {
    assert.throws(() => reader([0, 0, 0]).float(), XdrDecodeError);
    assert.throws(() => reader([0, 0, 0, 0, 0, 0, 0]).double(), XdrDecodeError);
  });
});

describe("XDR bool", () => {
  it("round-trips true and false as ints", () => {
    assert.deepEqual(
      encode((writer) => {
        writer.bool(true);
        writer.bool(false);
      }),
      [0, 0, 0, 1, 0, 0, 0, 0],
    );
    const input = reader([0, 0, 0, 1, 0, 0, 0, 0]);
    assert.equal(input.bool(), true);
    assert.equal(input.bool(), false);
  });

  it("rejects values other than 0 and 1", () => {
    assert.throws(() => reader([0, 0, 0, 2]).bool(), XdrDecodeError);
  });
});

describe("XDR fixed opaque", () => {
  it("pads to a multiple of four with zero bytes", () => {
    assert.deepEqual(
      encode((writer) =>
        writer.fixedOpaque(Uint8Array.from([1, 2, 3, 4, 5]), 5),
      ),
      [1, 2, 3, 4, 5, 0, 0, 0],
    );
    const input = reader([1, 2, 3, 4, 5, 0, 0, 0]);
    assert.deepEqual([...input.fixedOpaque(5)], [1, 2, 3, 4, 5]);
    input.done();
  });

  it("adds no padding when the length is aligned", () => {
    assert.deepEqual(
      encode((writer) => writer.fixedOpaque(Uint8Array.from([9, 8, 7, 6]), 4)),
      [9, 8, 7, 6],
    );
  });

  it("refuses data of the wrong length", () => {
    assert.throws(
      () => new XdrWriter().fixedOpaque(Uint8Array.from([1, 2]), 16),
      XdrEncodeError,
    );
  });

  it("returns a copy that later input changes do not affect", () => {
    const bytes = Uint8Array.from([1, 2, 3, 4]);
    const value = new XdrReader(bytes).fixedOpaque(4);
    bytes[0] = 0xff;
    assert.equal(value[0], 1);
  });

  it("fails on truncated data or padding", () => {
    assert.throws(() => reader([1, 2, 3]).fixedOpaque(4), XdrDecodeError);
    assert.throws(
      () => reader([1, 2, 3, 4, 5, 0]).fixedOpaque(5),
      XdrDecodeError,
    );
  });

  it("rejects non-zero padding", () => {
    assert.throws(() => reader([1, 0, 1, 0]).fixedOpaque(1), XdrDecodeError);
  });
});

describe("XDR variable opaque", () => {
  it("round-trips with a length prefix and padding", () => {
    const bytes = [0, 0, 0, 3, 0xa, 0xb, 0xc, 0];
    assert.deepEqual(
      encode((writer) => writer.opaque(Uint8Array.from([0xa, 0xb, 0xc]), 8)),
      bytes,
    );
    const input = reader(bytes);
    assert.deepEqual([...input.opaque(8)], [0xa, 0xb, 0xc]);
    input.done();
  });

  it("round-trips empty data as a zero length", () => {
    assert.deepEqual(
      encode((writer) => writer.opaque(new Uint8Array(0), 8)),
      [0, 0, 0, 0],
    );
    assert.equal(reader([0, 0, 0, 0]).opaque(8).length, 0);
  });

  it("accepts data at exactly the maximum length", () => {
    const bytes = [0, 0, 0, 4, 1, 2, 3, 4];
    assert.deepEqual(
      encode((writer) => writer.opaque(Uint8Array.from([1, 2, 3, 4]), 4)),
      bytes,
    );
    assert.deepEqual([...reader(bytes).opaque(4)], [1, 2, 3, 4]);
  });

  it("refuses to encode data over the maximum length", () => {
    assert.throws(
      () => new XdrWriter().opaque(Uint8Array.from([1, 2, 3, 4, 5]), 4),
      XdrEncodeError,
    );
  });

  it("rejects a declared length over the maximum", () => {
    assert.throws(
      () => reader([0, 0, 0, 5, 1, 2, 3, 4, 5, 0, 0, 0]).opaque(4),
      XdrDecodeError,
    );
  });

  it("rejects a declared length beyond the input", () => {
    assert.throws(
      () => reader([0xff, 0xff, 0xff, 0xff, 1, 2, 3, 4]).opaque(0xffffffff),
      XdrDecodeError,
    );
  });
});

describe("XDR string", () => {
  it("round-trips UTF-8 with a byte length prefix and padding", () => {
    const bytes = [0, 0, 0, 5, 0x63, 0x61, 0x66, 0xc3, 0xa9, 0, 0, 0];
    assert.deepEqual(
      encode((writer) => writer.string("café", 16)),
      bytes,
    );
    const input = reader(bytes);
    assert.equal(input.string(16), "café");
    input.done();
  });

  it("counts the maximum in bytes, not characters", () => {
    assert.throws(() => new XdrWriter().string("café", 4), XdrEncodeError);
    assert.doesNotThrow(() => new XdrWriter().string("café", 5));
  });

  it("rejects a declared length over the maximum", () => {
    assert.throws(
      () =>
        reader([0, 0, 0, 5, 0x61, 0x62, 0x63, 0x64, 0x65, 0, 0, 0]).string(4),
      XdrDecodeError,
    );
  });

  it("fails on truncated characters or padding", () => {
    assert.throws(
      () => reader([0, 0, 0, 3, 0x61, 0x62]).string(8),
      XdrDecodeError,
    );
    assert.throws(
      () => reader([0, 0, 0, 3, 0x61, 0x62, 0x63]).string(8),
      XdrDecodeError,
    );
  });
});

describe("XDR array length", () => {
  it("round-trips a count within the maximum", () => {
    assert.deepEqual(
      encode((writer) => writer.arrayLength(2, 2)),
      [0, 0, 0, 2],
    );
    assert.equal(
      reader([0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0]).arrayLength(2),
      2,
    );
  });

  it("refuses to encode a count over the maximum", () => {
    assert.throws(() => new XdrWriter().arrayLength(3, 2), XdrEncodeError);
  });

  it("rejects a declared count over the maximum", () => {
    assert.throws(() => reader([0, 0, 0, 3]).arrayLength(2), XdrDecodeError);
  });

  it("rejects a count whose elements cannot fit in the remaining input", () => {
    // Every XDR element takes at least four bytes.
    assert.throws(
      () => reader([0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0]).arrayLength(1000),
      XdrDecodeError,
    );
  });
});

describe("XDR end of value", () => {
  it("rejects trailing bytes", () => {
    const input = reader([0, 0, 0, 1, 0]);
    input.int();
    assert.throws(() => input.done(), XdrDecodeError);
  });
});

describe("XDR writer growth", () => {
  it("keeps every value written while the buffer grows", () => {
    const writer = new XdrWriter();
    for (let value = 0; value < 100; value += 1) {
      writer.int(value);
      writer.hyper(BigInt(value));
      writer.string("x".repeat(value), 1000);
    }

    const input = new XdrReader(writer.bytes());
    for (let value = 0; value < 100; value += 1) {
      assert.equal(input.int(), value);
      assert.equal(input.hyper(), BigInt(value));
      assert.equal(input.string(1000), "x".repeat(value));
    }
    input.done();
  });
});
