# Inventory reads and XML summaries

Status: resolved
Type: task
Blocked by: 05

Spec: ../spec.md (libvirt adapter: contracts `LibvirtInventoryPort`, XML reading).

Implement `LibvirtInventoryPort` for each host: machines (list and detail), machine XML (never secure), networks, storage pools, and the volumes in a pool.

- **XML parser.** Choose a maintained XML library that can round-trip documents, add it to the catalog, and record the choice under `## Answer`.
- **Summaries.** Parse into the summaries in spec stories 25–33, ignoring unknown elements.
- **Parse failures.** A machine whose XML fails to parse is listed with its identity, state and a warning.
- **Contract suite.** Write it now for reads: IDs, field presence, `NotFound` per call, and per-host isolation. Run it against the real adapter here. Ticket 09 runs it against the fake.
- **Integration script.** Add the adapter integration script against the containerised daemon from the RPC package, with two daemon containers acting as two hosts, plus a CI job.
- **XML fixtures:** virt-manager Linux UEFI, virsh BIOS, Windows 11 with TPM and Secure Boot, a transient domain, each network and pool type, and one malformed document.

Done when: The fixture tests and the contract suite against the real daemons pass. The integration script runs outside the default `pnpm test`. `pnpm check` passes.

## Answer

XML library: `@xmldom/xmldom` 0.9 (MIT, maintained, DOM with faithful write-back for later edits; any DOCTYPE is refused before parsing, so there is no entity expansion or XXE), added through the pnpm catalog. `LibvirtInventoryPort` (token `LIBVIRT_INVENTORY`, bound with `useExisting` and exported by `LibvirtModule`) reads machines (list and detail), machine XML (flags 0, never secure), networks, storage pools and volumes (identified by pool UUID plus name) for each host through the call pool; contract types cover stories 25-33 only. A machine, network, pool or volume whose XML does not parse is still listed with identity, state and a `warning`. Hand-written fixtures (virt-manager UEFI, virsh BIOS, Windows 11 with TPM and Secure Boot, transient, malformed, hostile entities, every forward mode and pool type, volumes) have a README saying so. The contract suite (`libvirt/testing/inventory-contract.ts`, driven by declarative seed data) covers IDs, field presence, `NotFound` for every call, per-host isolation, secrets absent from XML and abort; it runs against the adapter on two daemon containers via `pnpm test:libvirt-adapter`, outside `pnpm test`, and ticket 09 runs it against the fake. Deviations: volume capacity/allocation come from the volume XML (the test driver lacks `storageVolGetInfoFlags`) and are nullable; warnings also apply to networks, pools and volumes; `listVolumes` on a stopped pool is `InvalidState`; `kvmAvailable` keeps its regex; `startTestDaemon` gained an optional label.
