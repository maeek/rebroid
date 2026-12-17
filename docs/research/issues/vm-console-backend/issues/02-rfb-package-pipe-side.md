# RFB package: handshakes, client-message filter and fake server

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Ownership and module shape: `packages/rfb`; The pipe).

Create `packages/rfb` (`@rebroid/rfb`) as a standalone package, set up like `packages/libvirt-rpc`: its own build, tests and README.
- Use the licence from the spec's open decision 1, AGPL-3.0-or-later unless the user says otherwise.
- Register it in the package boundary check: exactly one consumer, the orchestrator.

Contents:
- **Upstream handshake** (the client toward a server):
  - versions 3.3, 3.7 and 3.8;
  - security `None` and `VNC Authentication`, with DES from `node:crypto` or a small vendored implementation;
  - a typed error for unsupported security;
  - `ClientInit` with a caller-chosen shared flag;
  - `ServerInit` parsed and also returned as raw bytes.
- **Downstream handshake** (the server toward a browser): offer 3.8 and `None` only, send `SecurityResult` OK, read `ClientInit`.
- **Client-message parser:** streaming over the closed set in the spec's table, with exact lengths and the limits:
  - SetEncodings at most 64 entries;
  - ClientCutText at most 256 KiB, S32 length with the extended form;
  - ClientFence payload at most 64;
  - SetDesktopSize at most 16 screens;
  - QEMU 255, subtypes 0 and 1.

  It emits typed messages with their raw bytes, and throws a typed protocol error on an unknown type, a bad length or an over-limit message.
- **Filter:** a pure function of a message and a policy `{ control, clipboard, resizeLocked }`. It returns pass, drop or rewrite: SetEncodings without the extended clipboard pseudo-encoding when there's no clipboard, and always without audio (−259) and XVP (−309).
- **`@rebroid/rfb/testing`:** an in-memory RFB 3.8 server. It can require VNC auth with a password, records the client messages it receives, sends Raw framebuffer updates, DesktopSize and ExtendedDesktopSize (including the "forwarded" status 4 with a scripted follow-up size), and extended-clipboard notify and provide. It returns a `Duplex` pair.

Done when: unit tests cover both handshakes (with auth and a wrong password), every message type split at every byte boundary, each limit, the filter rules, and the fake server's behaviours. The package's check passes and `pnpm boundaries` knows the package.

## Answer

Added `packages/rfb` (`@rebroid/rfb`, AGPL-3.0-or-later, no runtime dependencies) built like `libvirt-rpc`: upstream handshake (3.3/3.7/3.8; None and VNC Authentication; typed errors; caller-chosen shared flag; ServerInit parsed and raw), downstream handshake (3.8 and None only), a streaming client-message parser over the spec's closed set with the limits enforced from the header, a pure filter returning pass, drop or rewrite, and `@rebroid/rfb/testing` (an in-memory 3.3/3.7/3.8 server with optional VNC auth, message recording, Raw, DesktopSize, ExtendedDesktopSize including status 4 with a scripted follow-up, extended clipboard, plus `createDuplexPair`). 149 unit tests cover both handshakes (auth, wrong password), every message split at every byte boundary, each limit, the filter rules and the fake.

Deviations: Node 26's OpenSSL has no DES (`des-ecb` is unsupported), so DES is vendored and tested against NBS and OpenSSL-legacy vectors. The package is registered in `check-package-boundaries.mjs` with the orchestrator as sole consumer; because nothing imports it yet, an `awaitingFirstImport` allowance (and a knip ignore) lets the check pass while the orchestrator declares the dependency, to be removed by ticket 06. Dependency-cruiser rules keep the package standalone and importable only from `virtual-machines` and `libvirt/testing` (for the in-memory libvirt fake). The orchestrator Dockerfile builds the package.
