# RFB automation client

Status: resolved
Type: task
Blocked by: 02

Spec: ../spec.md (The automation console: the client).

In `@rebroid/rfb`, an RFB client over a `Duplex`, using the upstream handshake from 02 with shared=1:
- **Encodings:** Raw, CopyRect, ZRLE and Zlib (`node:zlib`), with a 32-bit true-colour pixel format.
- **Pseudo-encodings:** DesktopSize, ExtendedDesktopSize, QEMU Extended Key Event and extended clipboard.
- **Framebuffer:** kept current with incremental `FramebufferUpdateRequest`s while it's active, with a "settled" wait (no updates for N ms, or a deadline).
- **`screenshot()`** returns a PNG from the framebuffer, encoded with `node:zlib` and CRC-32.
- **`setDesktopSize(w, h)`** resolves with the status. Status 4 is "forwarded"; the call then waits up to a deadline for the new size.
- **Input:** `keyEvent(code, down)` as a QEMU Extended Key Event (scancode from a `KeyboardEvent.code` table, plus keysym), and `pointer(x, y, buttons)`.
- **Clipboard:** extended clipboard text with caps, notify, request and provide; `readText` and `writeText` with deadlines.
- **Lifecycle:** close, and typed errors.

Done when: unit tests run against the fake server from 02 and the recorded QEMU frames from 04 (Raw, ZRLE, Zlib), plus PNG output with a golden image, every `SetDesktopSize` status, and clipboard round-trips. The package's check passes.

## Answer

Added `RfbClient` to `@rebroid/rfb`: connects shared over any Duplex using the 02 handshake, requests a 32-bit true-colour format, decodes Raw, CopyRect, Zlib and ZRLE (persistent per-encoding inflate streams, output bounded against decompression bombs) plus DesktopSize, ExtendedDesktopSize, QEMU Extended Key Event and the extended clipboard, keeps the framebuffer current with incremental requests, and offers `settled()`, `screenshot()` (PNG via `node:zlib`, CRC-32), `keyEvent` (QEMU extended with a KeyboardEvent.code scancode table and keysym, plain KeyEvent fallback), `pointer`, `setDesktopSize` (resolves with the status; status 4 waits for the size up to a deadline), `readText`/`writeText` with deadlines, `close` and typed errors. The key tables are exported for ticket 11. The fake server gained opt-in `qemuLike`, `sendRaw`, clipboard options. Deviations: fixtures are synthetic (committed independent generator + files), because ticket 04's QEMU captures were not available; real-QEMU behaviour of clipboard caps and the initial ExtendedDesktopSize is unverified.
