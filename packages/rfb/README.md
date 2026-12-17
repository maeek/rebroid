# @rebroid/rfb

A TypeScript library for the RFB (VNC) protocol, as specified in [RFC 6143](https://www.rfc-editor.org/rfc/rfc6143) and the community [rfbproto](https://github.com/rfbproto/rfbproto) extensions. It contains no Rebroid concepts and is licensed AGPL-3.0-or-later.

It has no runtime dependencies. DES, which VNC Authentication needs, is vendored because Node 26's OpenSSL 3 build has no DES.

## Usage

```ts
import {
  ClientMessageParser,
  downstreamHandshake,
  filterClientMessage,
  upstreamHandshake,
} from "@rebroid/rfb";

// Toward a server (QEMU's VNC socket): 3.3, 3.7 and 3.8; None or VNC Authentication.
const upstream = await upstreamHandshake(serverStream, {
  shared: true,
  password,
  signal,
});
upstream.serverInitBytes; // forward unchanged to a viewer

// Toward a viewer (a browser): offers 3.8 and None only.
await downstreamHandshake(viewerStream, { signal });
viewerStream.write(upstream.serverInitBytes);

// Filter what the viewer sends.
const parser = new ClientMessageParser();
viewerStream.on("data", (chunk) => {
  for (const message of parser.push(chunk)) {
    const result = filterClientMessage(message, {
      control: true,
      clipboard: false,
      resizeLocked: false,
    });
    if (result.action === "pass") serverStream.write(message.raw);
    if (result.action === "rewrite") serverStream.write(result.bytes);
  }
});
```

Both handshakes read in paused mode, so bytes that follow the handshake stay in the stream. They write without waiting for the flush: keep an `'error'` listener on the streams. They reject with `RfbUnsupportedSecurityError`, `RfbAuthenticationError`, `RfbRefusedError`, `RfbProtocolError` or `RfbStreamClosedError`.

`ClientMessageParser` accepts a closed set of client messages (types 0, 2, 3, 4, 5, 6, 150, 248, 251 and QEMU 255 subtypes 0 and 1). It throws an `RfbProtocolError` with a `code` on an unknown type, a bad length or an over-limit message, as soon as the header shows it. The limits are in `rfbLimits`.

## Keyboard layouts

`@rebroid/rfb/keyboard` turns text into key strokes for a guest whose keyboard layout is known: `us`, `gb`, `de`, `fr`, `es`, `it`, `pl` (programmer), `se` and `ch-de`. It maps each character to a `KeyboardEvent.code` with Shift and AltGr, or to a dead key and the key it combines with (`ê` on `fr` is the circumflex key, then `e`).

```ts
import { planText } from "@rebroid/rfb/keyboard";

const { strokes, unmapped } = planText("Grüße\n", "de");
// strokes: [{ code: "KeyG", shift: true, altGr: false, offset: 0 }, ...]
// unmapped: runs no key produces, with their offsets in the text
```

The tables in `src/keyboard/layouts/` are generated from xkeyboard-config's symbols and libX11's Compose table by `scripts/generate-keyboard-layouts.mts`; edit the script, not the tables. Download the sources, then run `node scripts/generate-keyboard-layouts.mts --xkb <xkeyboard-config dir> --keysyms <X11/keysymdef.h> --compose <nls/en_US.UTF-8/Compose.pre>`.

## Testing

`@rebroid/rfb/testing` has an in-memory RFB server for tests:

```ts
import { createFakeRfbServer } from "@rebroid/rfb/testing";

const server = createFakeRfbServer({ password: "secret", resize: { kind: "forwarded" } });
const stream = server.connect(); // the client's end, a Duplex
```

It speaks 3.3, 3.7 and 3.8, can require VNC Authentication, records client messages, and sends Raw updates, DesktopSize, ExtendedDesktopSize (including status 4, "request forwarded", with a scripted follow-up size) and extended clipboard notify and provide. It sends what a test tells it to at once, without waiting for a FramebufferUpdateRequest. `createDuplexPair()` gives two connected in-memory streams.

## Development

```sh
pnpm --filter @rebroid/rfb build
pnpm --filter @rebroid/rfb test
```
