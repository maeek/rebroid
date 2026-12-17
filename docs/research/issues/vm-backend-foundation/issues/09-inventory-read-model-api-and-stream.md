# Inventory read model, scoped read API and live stream

Status: resolved
Type: task
Blocked by: 07, 08

Spec: ../spec.md (VM domain: Inventory read model, Caller scope, HTTP API (read routes), Live event stream; ADR-0004).

In `virtual-machines`:

- **Snapshot for each host.** A full build on `resynced`. Per-object re-reads debounced at about 250 ms. Removal on `undefined`. Pool volumes are read on demand and refreshed on pool events.
- **Read responses** carry, for each host, `available`, `stale` and `refreshedAt`.
- **Caller scope.** Either an owner user id or `all`. Until ticket 10, every machine is unowned, so only `all` sees machines.
- **Routes:**
  - `GET /virtual-machines/machines`
  - `GET /virtual-machines/hosts/{hostId}/machines/{uuid}` and `…/xml`
  - `GET …/networks`, `…/storage-pools` and `…/storage-pools/{poolUuid}/volumes` (`all` only)

  All behind `RequiresFeature('feature.virtual-machines')`, with the spec's error table, in OpenAPI.
- **Live stream.** A stream-token endpoint and a WebSocket that sends machine summaries and host states filtered by scope. Copy the automation run events stream: token minting, the WebSocket endpoint and ending on revocation.
- **Fake.** An in-memory fake for every libvirt contract token, with several hosts, scriptable changes, drop and restore, and injected errors. Run the contract suite from 07 and 08 against it.

Done when: Seam 1 tests cover:
- inventory before the first connect, while connected and stale;
- one host down while another is up;
- event patching and debounce;
- scope filtering;
- not found;
- the stream receiving changes, filtered and ended on revocation;
- the feature guard.

The contract suite passes on the fake. `pnpm check` and `pnpm openapi:check` pass.

## Answer

The VM domain now has an inventory read model (`InventoryReadModel`) that builds each host's machines, networks and pools on `resynced`, patches them from events (re-read after a 250 ms per-object debounce, removal on `undefined`, volumes on demand and refreshed on pool events) and keeps the last snapshot, marked stale, while a host is down. Every read carries per host `available`, `stale` and `refreshedAt`. Reads take a caller (`x-rebroid-vm-user` plus `x-rebroid-vm-scope: all|owner`) from the BFF: owners see machines they own (nobody until ticket 10, through the `MACHINE_OWNERSHIP` seam), out-of-scope machines answer 404, host-level reads need `all`. Routes `GET /virtual-machines/machines`, `.../hosts/{hostId}/machines/{uuid}[/xml]`, `.../networks`, `.../storage-pools`, `.../storage-pools/{poolUuid}/volumes` and `POST /virtual-machines/events/token` are behind `RequiresFeature('feature.virtual-machines')`, in OpenAPI, with the error mapping from ticket 06. The WebSocket `/api/v1/virtual-machines/events/ws` copies the automation stream (single-use 60 s token, authorization expiry ends the stream, feature off ends it) and sends a scoped snapshot, host states and machine changes. `InMemoryLibvirt` (`libvirt/testing`) implements all three contract tokens for several hosts with scripted changes, drop/restore, injected errors and held calls, and passes both contract suites. Deviations: the host-level 403 `scope_forbidden`; spec files may import `libvirt/testing` (new boundary rule); small web changes to make the already-merged flag and error codes type-check; the stream ends at token expiry, with no separate revoke call.
