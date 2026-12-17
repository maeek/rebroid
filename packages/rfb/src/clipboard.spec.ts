import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import {
  clipboardWireBytes,
  encodeClipboardCaps,
  encodeClipboardNotify,
  encodeClipboardProvide,
  encodeClipboardRequest,
  parseExtendedClipboard,
} from "./clipboard";
import { clipboardFlag } from "./constants";
import { RfbProtocolError } from "./errors";

/** The body of an encoded ClientCutText: everything after its 8-byte header. */
const body = (message: Buffer) => message.subarray(8);

describe("extended clipboard", () => {
  it("round-trips text, turning LF into CRLF on the wire and back", () => {
    const message = encodeClipboardProvide("line one\nline two ✓");
    assert.equal(message.readInt32BE(4) < 0, true);
    const parsed = parseExtendedClipboard(body(message), 1024);
    assert.deepEqual(parsed, {
      action: "provide",
      formats: clipboardFlag.text,
      text: "line one\nline two ✓",
    });
    assert.equal(clipboardWireBytes("a\nb"), 5);
  });

  it("encodes caps, request and notify with the right action bits", () => {
    const caps = parseExtendedClipboard(body(encodeClipboardCaps(4096)), 10);
    assert.deepEqual(caps, {
      action: "caps",
      formats: clipboardFlag.text,
      sizes: [4096],
    });
    assert.deepEqual(
      parseExtendedClipboard(body(encodeClipboardRequest()), 10),
      {
        action: "request",
        formats: clipboardFlag.text,
      },
    );
    assert.deepEqual(
      parseExtendedClipboard(body(encodeClipboardNotify()), 10),
      {
        action: "notify",
        formats: clipboardFlag.text,
      },
    );
  });

  it("skips formats it does not use and stops at the text terminator", () => {
    const flags =
      clipboardFlag.provide | clipboardFlag.text | clipboardFlag.rtf;
    const entry = (data: Buffer) =>
      Buffer.concat([
        Buffer.from([data.length >> 24, 0, 0, data.length & 255]),
        data,
      ]);
    const payload = deflateSync(
      Buffer.concat([
        entry(Buffer.from("hi\0junk")),
        entry(Buffer.from("{rtf}")),
      ]),
    );
    const header = Buffer.alloc(4);
    header.writeUInt32BE(flags >>> 0);
    const parsed = parseExtendedClipboard(
      Buffer.concat([header, payload]),
      100,
    );
    assert.equal(parsed.action === "provide" && parsed.text, "hi");
  });

  it("rejects inflated data over the limit and malformed bodies", () => {
    const big = encodeClipboardProvide("x".repeat(5000));
    assert.throws(
      () => parseExtendedClipboard(body(big), 100),
      (error) =>
        error instanceof RfbProtocolError && error.code === "over_limit",
    );
    assert.throws(
      () => parseExtendedClipboard(Buffer.alloc(2), 100),
      RfbProtocolError,
    );
    assert.throws(
      () => parseExtendedClipboard(Buffer.alloc(4), 100),
      RfbProtocolError,
    );
    const flags = Buffer.alloc(4);
    flags.writeUInt32BE((clipboardFlag.provide | clipboardFlag.text) >>> 0);
    assert.throws(
      () =>
        parseExtendedClipboard(Buffer.concat([flags, Buffer.from("zz")]), 100),
      (error) =>
        error instanceof RfbProtocolError && error.code === "malformed",
    );
  });
});
