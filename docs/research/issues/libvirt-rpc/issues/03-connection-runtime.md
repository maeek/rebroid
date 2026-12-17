# Connection runtime, errors and fixture replay

Status: resolved
Type: task
Blocked by: 02

Spec: ../spec.md (Modules: Connection runtime, Errors, Transports (Unix only here); Interface shapes; Testing Decisions: primary seam). Research section 4 (Runtime).

Build `connectUnix` and the client over any `Duplex`: framing and header validation, serials, handshake (keepalive feature, `AUTH_LIST`, `AUTH_POLKIT`, `CONNECT_OPEN`, lib version), generated method dispatch, `AbortSignal`, keepalive with timeout, `closed`, `close()`, and the error classes. Add the fixture replay harness over a fake `Duplex` and a recorder script.

Prior art: `/Users/maek/Projects/rebroid/docs/research/libvirt-typescript-client-prototype/client.ts` and `frames-sample.txt`.

Done when fixture scenarios cover handshake (none, polkit, SASL-only), list and get, daemon error, unknown procedure, abort with a late reply, keepalive ping/pong and timeout, connection loss with pending calls, and malformed or oversized frames.

## Answer

Merged to `feat/libvirt-rpc` (98d1aad5, 6403c198). Handshake order follows libvirt: auth, keepalive probe, open. `close()` has no timeout. Polkit and keepalive fixtures are hand-built; the Linux polkit check is still open. Notes: side-session-notes/…/libvirt-rpc/03-notes.md.
