# @rebroid/rfb

A TypeScript library for the RFB (VNC) protocol, as specified in [RFC 6143](https://www.rfc-editor.org/rfc/rfc6143) and the community [rfbproto](https://github.com/rfbproto/rfbproto) extensions.
It contains no Rebroid concepts and is licensed AGPL-3.0-or-later.

It has no runtime dependencies.
VNC Authentication needs DES, which OpenSSL 3 no longer offers, so it uses Node's triple DES with one key three times, which gives the same result.

## Usage

```ts
import {
  ClientMessageParser,
  downstreamHandshake,
  filterClientMessage,
  upstreamHandshake,
  upstreamInitHandshake,
  upstreamSecurityHandshake,
} from "@rebroid/rfb";

// Toward a server (QEMU's VNC socket): 3.3, 3.7 and 3.8; None or VNC Authentication.
const upstream = await upstreamHandshake(serverStream, {
  shared: true,
  password,
  signal,
});
upstream.serverInitBytes; // forward unchanged to a viewer

// The same handshake in two phases, so the password can stay with whoever opened
// the stream: security (version, security type, VNC Authentication, SecurityResult),
// then init (ClientInit, ServerInit).
// `password` can be a function, which is called only when the server wants one.
await upstreamSecurityHandshake(serverStream, { password, signal });
const { serverInitBytes } = await upstreamInitHandshake(serverStream, {
  shared: true,
  signal,
});
// RfbClient.connect(stream, { securityDone: true }) takes up after the security phase.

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

Both handshakes read in paused mode, so bytes that follow the handshake stay in the stream.
They write without waiting for the flush: keep an `'error'` listener on the streams.
They reject with `RfbUnsupportedSecurityError`, `RfbAuthenticationError`, `RfbRefusedError`, `RfbProtocolError` or `RfbStreamClosedError`.

`ClientMessageParser` accepts a closed set of client messages (types 0, 2, 3, 4, 5, 6, 150, 248, 251 and QEMU 255 subtypes 0 and 1).
It throws an `RfbProtocolError` with a `code` on an unknown type, a bad length or an over-limit message, as soon as the header shows it.
The limits are in `rfbLimits`.

## Automation client

`RfbClient` drives a VM console over any `Duplex`: it keeps a framebuffer current, takes screenshots, sends keys and pointer events, resizes the desktop and moves clipboard text.

```ts
import { RfbClient } from "@rebroid/rfb";

const client = await RfbClient.connect(stream, { password });
await client.settled({ quietMs: 250, timeoutMs: 5000 }); // true: quiet, false: still changing
const png = client.screenshot(); // Buffer
client.keyEvent("KeyA", true); // KeyboardEvent.code; QEMU Extended Key Event once acknowledged
client.pointer(100, 50, 0b001); // x, y, button mask
const { status, applied } = await client.setDesktopSize(1280, 720); // status 4: forwarded, waits for the size
await client.writeText("hello");
const text = await client.readText();
await client.close();
```

It connects shared, requests a 32-bit little-endian true-colour format and decodes Raw, CopyRect, Zlib and ZRLE (one zlib stream per encoding and connection, output bounded by the rectangle) plus DesktopSize, ExtendedDesktopSize, QEMU Extended Key Event and extended clipboard.
Failures are typed: `RfbTimeoutError`, `RfbUnsupportedError`, `RfbUnknownKeyError`, `RfbProtocolError` and `RfbStreamClosedError`; `client.closed` resolves with the reason when the connection ends.
The key tables (`xtScancode`, `qemuKeycode`, `keysymForCode`) are exported for other keyboard code.

## Continuous updates

A VNC server sends one update for each request, so a viewer gets one for each round trip unless both have RFB's continuous updates. noVNC has them and QEMU does not.
`withContinuousUpdates` adds them to the stream of a server that is past the security handshake:

```ts
import { withContinuousUpdates } from "@rebroid/rfb";

const viewerSide = withContinuousUpdates(serverStream, {
  isQemu: true, // offers them at once and keeps QEMU looking for changes
});
```

Put it as near to the server as possible, because every request it makes crosses the way between them.
It asks for the next update when the viewer's connection has almost carried the last one, which it learns from the viewer's answers to a fence after each.
A viewer that does not list the extension, and a server that has it, see no difference, so wrapping a stream twice is harmless.

RFB cannot say how many updates a viewer wants, so the compression level that it asks for sets a limit as well (`@rebroid/rfb/update-rate`): 20 a second from level 4, 8 from level 6, none below.

### Video

With `openPictures`, a source of your own makes the updates of a viewer that lists the Open H.264 and Tight encodings, continuous updates and fences, and takes noVNC's 32-bit pixels.
The server then only gets the viewer's input and says what is not a picture.
`withContinuousUpdates` asks the source for one FramebufferUpdate at a time, tells it what the connection carries (`limit`, in kbit/s and x264's CRF, from the viewer's quality level), and goes back to the server when the source fails or ends.
Quality level 9 means exact pixels, so no video.
`@rebroid/libvirt-adapter` has the source for QEMU.

### Sound

With `openSound`, a source of your own gives the sound of the machine to a viewer that lists `opusAudio`.
That is a private encoding number (`0x4f505553`), so only a viewer made for it gets sound.
The source calls `begin`, then `packet` for each Opus packet of 20 ms, 48 kHz and stereo, and `end`.
They go out as QEMU's audio messages (type 255, submessage 1), whose data is one packet, between the messages of the server.
Packets are dropped while the viewer is behind.
The source stops when the viewer no longer lists the encoding, and is opened again when it does.

## Keyboard layouts

`@rebroid/rfb/keyboard` turns text into key strokes for a guest whose keyboard layout is known: `us`, `gb`, `de`, `fr`, `es`, `it`, `pl` (programmer), `se` and `ch-de`.
It maps each character to a `KeyboardEvent.code` with Shift and AltGr, or to a dead key and the key it combines with (`ê` on `fr` is the circumflex key, then `e`).

```ts
import { planText } from "@rebroid/rfb/keyboard";

const { strokes, unmapped } = planText("Grüße\n", "de");
// strokes: [{ code: "KeyG", shift: true, altGr: false, offset: 0 }, ...]
// unmapped: runs no key produces, with their offsets in the text
```

The tables in `src/keyboard/layouts/` are generated from xkeyboard-config's symbols and libX11's Compose table by `scripts/generate-keyboard-layouts.mts`; edit the script, not the tables.
Download the sources, then run `node scripts/generate-keyboard-layouts.mts --xkb <xkeyboard-config dir> --keysyms <X11/keysymdef.h> --compose <nls/en_US.UTF-8/Compose.pre>`.

## Testing

`@rebroid/rfb/testing` has an in-memory RFB server for tests:

```ts
import { createFakeRfbServer } from "@rebroid/rfb/testing";

const server = createFakeRfbServer({
  password: "secret",
  resize: { kind: "forwarded" },
});
const stream = server.connect(); // the client's end, a Duplex
```

It speaks 3.3, 3.7 and 3.8, can require VNC Authentication, records client messages, and sends Raw updates, DesktopSize, ExtendedDesktopSize (including status 4, "request forwarded", with a scripted follow-up size) and extended clipboard notify and provide.
It sends what a test tells it to at once, without waiting for a FramebufferUpdateRequest; `sendRaw` writes arbitrary bytes.
With `qemuLike: true` it answers the first update request like QEMU (key extension acknowledgement, initial ExtendedDesktopSize, a black frame), which `RfbClient.connect` needs.
`createDuplexPair()` gives two connected in-memory streams.

`fixtures/` holds Raw, CopyRect, Zlib and ZRLE frame sequences (`*.rfb`, the bytes a server sends after the handshake), the framebuffer each must produce (`*.rgb`) and a golden PNG.
`fixtures/generate.mjs` makes them with its own encoders and imports nothing from `src`.
These are synthetic.
`fixtures/qemu/` holds frames recorded from a real QEMU; `pnpm test:console-integration --capture-fixtures` rewrites them.
[`fixtures/README.md`](fixtures/README.md) describes every file.

## Development

```sh
pnpm --filter @rebroid/rfb build
pnpm --filter @rebroid/rfb test
```
