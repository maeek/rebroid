# Review: making `@rebroid/libvirt-rpc` a standalone public package

Date: 2026-12-17. Scope: `packages/libvirt-rpc` at `dev` (397e21b9 plus the uncommitted event-sequence fix), and how the orchestrator's `libvirt` module uses it. Verified against a real libvirtd 12.0.0 / QEMU 10.2.1 with KVM on this machine (see the KVM test run notes in the session that produced this file).

## Status

Updated 2026-12-17. Done on `dev`:

- **Packaging (proposal 2), except the release decisions.** The library build is split from the test build (`dist/` against `test-dist/`). The package now has a `files` list and a `publishConfig.exports` without the source condition. `engines` is `>=20`, and a CI job runs the compiled tests on Node 20, 22 and 24. SSH moved to `@rebroid/libvirt-rpc/ssh`, with `ssh2` as an optional peer dependency (`^1.17.0`); the orchestrator now depends on `ssh2` itself. `pnpm pack:check`, which is part of `pnpm libvirt-rpc:check`, packs the package and refuses a bad tarball. JS source maps are inlined. Declaration maps are off, because `src/` is not shipped. See the package README's "Package layout".
- **SSH tests (proposal 7).** The fake sshd's PATH now holds only the test stubs plus `sh` and `grep`. A host with libvirt installed no longer hides the fallback paths, and the read-only fallback test no longer connects to a real socket. This uncovered a real bug: a remote command that failed at once lost its exit status, because ssh2 emitted `exit` before the listener was attached. `openChannel` now records the exit status in the exec callback.
- **Event order across subscriptions.** `eventSequence(event)` (see proposal 7) is in the package, and the orchestrator's inventory events emit each burst in arrival order.

Still open from proposal 2: the public name, dropping `private` (`pnpm packages:check` requires it until a publishing policy is approved), a changelog with release tooling, npm provenance and an ESM build. Proposals 1, 3, 4, 5, 6 and 8 and the rest of 7 are untouched.

## Verdict

The core is sound and already **deep** where it matters most:

- `connect(duplex, options)` is a good **seam**. One handshake serves Unix, TLS and SSH, and tests replay recorded daemon sessions through the same **interface** callers use.
- Connection behaviour is hidden behind a small **interface**: serial matching, keepalive, the `close()` deadline and connection loss fanned out to every call.
- Stream flow control and stream state are hidden behind plain Node `Readable`/`Writable`/`Duplex` objects.
- Errors carry every libvirt field, and `UnknownProcedureError` is detected without relying on the daemon's locale.
- Against a real KVM daemon, every call, event, stream, console and keepalive check passed.

What stops it from being publishable is mostly **scope and packaging**, not code quality. The procedure set is Rebroid's needs, the build ships tests, `ssh2` is a hard dependency, and consumers have no test **adapter**. A few **interface** spots are also shallower than they need to be for strangers.

## Ranked proposals

### 1. Decide the procedure scope (blocking)

The allowlist (`scripts/allowlist.txt`) holds 83 procedures picked for Rebroid: reads, power actions, three event families and three streams. A public user immediately needs `domainDefineXml`, `domainUndefineFlags`, snapshots, device attach and detach, network and pool define/create/destroy, `secret*` and `nodeDevice*`. Every missing procedure means a fork or a pull request. The package therefore still carries a Rebroid concept: *what Rebroid calls*.

Options:

- **A. Generate everything the generator can encode** (about 450 procedures). Exclude only FD-passing procedures (`*_WITH_FDS`) and any the generator rejects, and list the exclusions. Mark each generated method with its `since` version, which `remoteProcedures` already carries. Keep integration coverage for representative shapes: typed parameters, optional and union return values, every stream kind and every event family. The release pipeline's encoding diff already protects existing procedures across libvirt bumps.
- **B. Keep an allowlist, but publish it as a "supported" tier.** Also offer an untyped escape hatch, `client.call(procedureNumber, encode, decode)`, through the existing `ProcedureTransport`.
- **C. Stay curated** and accept pull requests. This is the lowest risk for Rebroid, but the least useful package for anyone else.

Recommendation: **A**. The generator, the encoding diff and the `.x` source are the real implementation. Leaving procedures out does not make the package safer; it only makes it narrower. Rebroid keeps its own guarantees through its adapter contract tests. The 2026-12 spec rejected generating everything "without review". A per-shape integration test plus the encoding diff is that review.

The same applies to events. Only 10 domain event IDs, network lifecycle and two storage-pool IDs are decodable. Node-device and secret event families are missing, as are the remaining domain events (watchdog, IO error, graphics, block threshold, memory failure and others).

### 2. Packaging and build (blocking)

| Problem | Fix |
| --- | --- |
| `tsc -p tsconfig.json` compiles `*.spec.ts`, `src/testing/` and `src/integration/` into `dist/`. With no `files` field, `npm publish` would ship them, along with `fixtures/`, `scripts/` and `integration/`. | Add a `tsconfig.build.json` that excludes specs, testing and integration code, and `"files": ["dist", "LICENSE", "README.md"]`. Keep the spec build separate. |
| `exports["."]["@rebroid/source"] → ./src/index.ts` points at a file the tarball won't contain. | Drop the condition from the published manifest (`publishConfig.exports`, or a prepack step). |
| `"private": true`, name `@rebroid/libvirt-rpc`, no `repository`, `homepage`, `keywords`, `engines` or `sideEffects` audit. | Pick a neutral name (check npm availability: `libvirt-rpc`, `@<scope>/libvirt`). Add `engines` (the code uses only stable Node APIs; target Node 20+ and run CI on 20, 22 and 24, not only 26). |
| CommonJS only. | Fine for Node (ESM can import it). Optionally dual-publish ESM. Add `declarationMap` and source maps. |
| `ssh2` is a hard dependency and `index.ts` imports `ssh.ts`, so every user installs ssh2 and its optional native `cpu-features`. | Move SSH to a subpath export (`.../ssh`) and make `ssh2` an optional peer dependency. Do the same for TLS for symmetry, or keep it in the main entry since it is built in. |
| `catalog:` versions | `pnpm publish` rewrites them, but check the packed manifest in CI (`pnpm pack` and inspect). |
| No release process | Add changesets (or similar), a CHANGELOG, npm provenance, and a semver policy that says how libvirt pin bumps map to versions (new procedures are minor, a changed encoding is major). |

Licensing is already right: LGPL-2.1-or-later, the notice is in the generated files, and the source is derived from libvirt's `.x` files. The README should explain in a sentence what LGPL means for applications that bundle it.

### 3. Ship a test adapter for consumers (high leverage)

The orchestrator wrote `testing/fake-libvirt.ts` (148 lines) and `testing/fake-event-client.ts` (about 200 lines). Together they re-implement `LibvirtClient`'s shape and `EventSubscription`'s buffering, overflow and end semantics. That is a second **adapter** of an **interface** the package never declared, and it drifts. The cross-subscription ordering fix had to be mirrored into the fake by hand.

The package already has the right internal **seam**: `connect(duplex)` plus `ReplayDaemon` in `src/testing/fixture-replay.ts`. Publish a `.../testing` entry with:

- `createFakeDaemon()`: a scripted in-process daemon over a `Duplex` pair. A test registers handlers per procedure (`daemon.on("domainGetState", (args) => ret)`), can `emit` events, and can `drop()` the connection. Tests then use the **real** `LibvirtClient` through `connect(duplex)`. Replace, don't layer: buffering, overflow, ordering and close semantics come from the real implementation.
- The recorded-fixture replayer, for byte-level tests.

The deletion test: delete the orchestrator's two fakes and the complexity disappears instead of reappearing, because the real client is used.

### 4. Hide wire details in call arguments (medium)

Several arguments are protocol mechanics that every caller has to learn and repeat:

- `needResults: 1` on every `connectListAll*` and `*ListAll*` call, which is always 1 in practice.
- `flags: 0` on almost every call.
- No-argument procedures take `(options)` while the others take `(args, options)`. Easy to get wrong from JavaScript (this run passed a signal in the wrong position and got no type error, because the test script was plain `.mjs`).
- Single-field returns: `{ hostname }`, `{ capabilities }`, `{ dom }`.

Have the generator make `flags` optional (default 0) and default `needResults` to 1. Consider a single argument object for every procedure, `call({ ...args }, { signal })`, so the position never changes. Leave return shapes wire-faithful: unwrapping single fields saves little and breaks the 1:1 mapping to libvirt's documentation, which is the package's main selling point.

### 5. Concurrency limit inside the client (medium)

The README warns that libvirtd processes at most `max_client_requests` (default 5) calls per client. On the real daemon, 40 overlapping calls all succeeded: the daemon queues them rather than failing them. The cost is head-of-line blocking. Keepalive pongs and event registrations wait behind slow calls, so a burst of slow calls can trip the keepalive timeout. The orchestrator re-implements a per-connection limit (`MAX_IN_FLIGHT_PER_CONNECTION = 4` in `call-pool.ts`) to avoid this.

Add `ConnectOptions.maxConcurrentCalls` (default 4 or 5). Excess calls queue in the client and the queue honours `signal`. Keepalive and event deregistration bypass the queue. Every user gets the safe behaviour without writing a pool; the orchestrator keeps its pool only for its multi-connection policy.

### 6. Generic helpers callers re-implement (small, cheap)

Found in the orchestrator. Every user will need them:

- `formatUuid(bytes)` / `parseUuid(text)` (`apps/orchestrator/src/libvirt/inventory/uuid.ts`).
- `formatLibvirtVersion(n)` and a parsed `client.version` (`{ major, minor, release }`) next to the raw `libVersion` (`connection/host-info.ts`).
- Classification of transient errors, i.e. which `ErrorNumber`s and `ConnectionClosedError` reasons are worth retrying (`connection/error-mapping.ts`). Ship it as a small predicate, `isTransient(error)`, and leave policy to the caller.

### 7. Smaller interface issues

- The read-stream refusal on a shared connection throws a plain `Error` (noted in ticket 05). Make it a named `SharedConnectionStreamError` so callers can tell it apart without matching text.
- `LibvirtClient` is exported as a class whose constructor takes the internal `Connection`. Export it as a type only (keep `instanceof` checks possible through a branded check), so the constructor is not part of the public **interface**.
- `export type * from "./generated/protocol"` exports every internal type, including `NetMessageHeader`, `ProcedureTransport` and the encoders' value types. Export only argument and return types and the handle types (`NonnullDomain` and the like). Everything exported becomes semver surface.
- The console buffer limit (4 MiB) and stream chunk size (256 KiB) are hard-coded. Expose the console limit as a per-call option.
- Serial wrap-around reuses serial 1 without checking whether it is still pending. Harmless in practice (it needs 4 billion calls on one connection) but a one-line check.
- The event ordering fix (`eventSequence`) is a primitive. A deeper **interface** would be one merged subscription per connection, `client.events([...ids], options)`, yielding `{ family, eventID, event }` in arrival order. Callers wanting "everything on this host" would not need to merge streams themselves. The orchestrator is the second caller that would use it.
- The SSH transport intentionally has no host-key bypass, agent or `~/.ssh` lookup. That is good for Rebroid, but public users will ask for a `hostVerifier(key) => boolean` callback and agent support. Offering the callback keeps "no bypass" as the documented default.
- Only `none` and `polkit` authentication. Plain TCP (`listen_tcp`) defaults to SASL, so remote TCP users are locked out. State this prominently in the README, or implement SASL `PLAIN`/`SCRAM` later.
- The 3 `connectSsh` unit tests fail on machines that have a real `virt-ssh-helper` in `/usr/bin`. The fake server runs commands on `PATH=<stubs>:/usr/bin:/bin`, so the "no helper → nc fallback" path never runs. Give the stubs their own `sh` and run on `PATH=<stubs>` only, or stub `virt-ssh-helper` as missing explicitly. A public package's tests must pass on a libvirt host.

### 8. Documentation for strangers

The README is accurate but dense, and written for Rebroid maintainers (fixtures, the update workflow and CI caches sit in the user README). Split it:

- A README with a quick start, a transport table, an auth matrix (none, polkit, SASL missing), a compatibility table (libvirt and Node versions tested), and the three protocol limits (no cancellation, per-client call limit, no per-stream flow control).
- Generated API reference (typedoc) listing every procedure with its `since` and a link to libvirt's documentation.
- `CONTRIBUTING.md` for the generator, fixtures, the recorder and the libvirt update process.

## Suggested order

1. Packaging fixes (2) and the SSH test fix (7). Nothing else matters if the tarball is wrong.
2. Procedure and event scope (1), with per-shape integration tests.
3. Argument ergonomics (4), done in the generator before the first public version, since changing them later breaks the API.
4. Test adapter (3), then move the orchestrator onto it.
5. Concurrency limit (5) and helpers (6).
6. The remaining interface cleanups (7) before 1.0, since they all shrink the public surface.

Proposals 1, 4 and 7 change the public **interface**. They are cheapest before anyone outside Rebroid depends on it.
