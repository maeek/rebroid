import { deflateSync, inflateSync } from "node:zlib";
import { clipboardFlag } from "./constants";
import { RfbProtocolError } from "./errors";
import { encodeClientCutText } from "./messages";

const formatMask = 0xffff;

/** An extended clipboard message body: the flags and what follows them. */
export type ExtendedClipboardMessage =
  | { action: "caps"; formats: number; sizes: number[] }
  | { action: "request"; formats: number }
  | { action: "peek" }
  | { action: "notify"; formats: number }
  | { action: "provide"; formats: number; text: string | undefined };

const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value >>> 0);
  return bytes;
};

const bitCount = (value: number) => {
  let count = 0;
  for (let rest = value; rest !== 0; rest >>>= 1) count += rest & 1;
  return count;
};

/** UTF-8 text with CRLF line ends and a terminating NUL (rfbproto, Extended Clipboard). */
const toWireText = (text: string) =>
  Buffer.from(`${text.replace(/\r?\n/g, "\r\n")}\0`, "utf8");

const fromWireText = (data: Buffer) => {
  const end = data.indexOf(0);
  const body = end === -1 ? data : data.subarray(0, end);
  return body.toString("utf8").replace(/\r\n/g, "\n");
};

/**
 * Parses the body of a ServerCutText with a negative length. `maxBytes`
 * bounds what a provide message may inflate to.
 */
export const parseExtendedClipboard = (
  body: Buffer,
  maxBytes: number,
): ExtendedClipboardMessage => {
  if (body.length < 4) {
    throw new RfbProtocolError(
      "bad_length",
      "Extended clipboard flags missing",
    );
  }
  const flags = body.readUInt32BE(0);
  const formats = flags & formatMask;
  if (flags & clipboardFlag.caps) {
    const sizes: number[] = [];
    const count = bitCount(formats);
    for (let index = 0; index < count; index += 1) {
      if (4 + index * 4 + 4 > body.length) {
        throw new RfbProtocolError(
          "bad_length",
          "Clipboard caps sizes missing",
        );
      }
      sizes.push(body.readUInt32BE(4 + index * 4));
    }
    return { action: "caps", formats, sizes };
  }
  if (flags & clipboardFlag.request) return { action: "request", formats };
  if (flags & clipboardFlag.peek) return { action: "peek" };
  if (flags & clipboardFlag.notify) return { action: "notify", formats };
  if (flags & clipboardFlag.provide) {
    return {
      action: "provide",
      formats,
      text: parseProvidedText(body.subarray(4), formats, maxBytes),
    };
  }
  throw new RfbProtocolError(
    "malformed",
    "Extended clipboard flags carry no action",
  );
};

const parseProvidedText = (
  compressed: Buffer,
  formats: number,
  maxBytes: number,
): string | undefined => {
  let inflated: Buffer;
  try {
    inflated = inflateSync(compressed, { maxOutputLength: maxBytes });
  } catch (error) {
    const overflow =
      (error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE";
    throw new RfbProtocolError(
      overflow ? "over_limit" : "malformed",
      overflow
        ? "Clipboard data inflates past the limit"
        : "Clipboard data is not valid zlib data",
    );
  }
  // One size and data pair per format bit, lowest bit first.
  let offset = 0;
  let text: string | undefined;
  for (let bit = 0; bit < 16; bit += 1) {
    if (!(formats & (1 << bit))) continue;
    if (offset + 4 > inflated.length) {
      throw new RfbProtocolError("bad_length", "Clipboard data truncated");
    }
    const size = inflated.readUInt32BE(offset);
    offset += 4;
    if (offset + size > inflated.length) {
      throw new RfbProtocolError("bad_length", "Clipboard data truncated");
    }
    if (bit === 0) {
      text = fromWireText(inflated.subarray(offset, offset + size));
    }
    offset += size;
  }
  return text;
};

const extended = (flags: number, body: Buffer = Buffer.alloc(0)) =>
  encodeClientCutText(Buffer.concat([u32(flags), body]), true);

/** Our capabilities: text only, with `maxBytes` as the largest text we take unsolicited. */
export const encodeClipboardCaps = (maxBytes: number): Buffer =>
  extended(
    clipboardFlag.caps |
      clipboardFlag.text |
      clipboardFlag.request |
      clipboardFlag.notify |
      clipboardFlag.provide,
    u32(maxBytes),
  );

export const encodeClipboardNotify = (): Buffer =>
  extended(clipboardFlag.notify | clipboardFlag.text);

export const encodeClipboardRequest = (): Buffer =>
  extended(clipboardFlag.request | clipboardFlag.text);

export const encodeClipboardProvide = (text: string): Buffer => {
  const data = toWireText(text);
  return extended(
    clipboardFlag.provide | clipboardFlag.text,
    deflateSync(Buffer.concat([u32(data.length), data])),
  );
};

/** The size of `text` as it goes on the wire (UTF-8, CRLF line ends, the NUL included). */
export const clipboardWireBytes = (text: string): number =>
  toWireText(text).length;
