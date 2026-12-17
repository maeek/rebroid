# Spike: how the orchestrator talks to libvirt

Status: resolved
Type: research
Blocked by: none

Spec: ../spec.md (phase 1, Implementation sketch).

Compare, with a throwaway prototype against a local libvirtd:

- a Go agent using `libvirt.org/go/libvirt`, with a narrow HTTP or gRPC API for the orchestrator;
- libvirt-dbus called from Node;
- `virsh` with XML output (expected to lose: kept as a baseline).

For each: list domains, networks and pools; start and stop a domain; subscribe to lifecycle events; connect over the local socket and over `qemu+ssh://`. Note how each is deployed next to the Compose stack, what access it needs (socket group, polkit), and how errors map to Rebroid's failure codes.

Done when the choice and its reasons are written under `## Answer`.

## Answer

Partial answer from the TypeScript-client research: [libvirt-typescript-client.md](../../../libvirt-typescript-client.md). It compares a pure TypeScript client of libvirt's RPC protocol (modelled on DigitalOcean's go-libvirt) with the Go agent. libvirt-dbus and `virsh` were not evaluated.

- **Recommendation: a TypeScript RPC client as a standalone workspace package (`packages/libvirt-rpc`), not a Go agent.** It is generated from a vendored `remote_protocol.x` and `libvirt-api.xml` and has no Rebroid concepts. The orchestrator's `libvirt` module adapts it behind `libvirt/contracts`. The package is licensed LGPL-2.1-or-later, and AGENTS.md and CONTRIBUTING.md now allow this kind of package.
- **Prototype**: ~1,000 hand-written lines generate bindings for all 456 procedures. Against a real daemon (libvirt 12.5.0) it connected, listed domains, read XML, received lifecycle events (including changes made by `virsh`), mapped errors, aborted a call, answered keepalives, and uploaded and downloaded a volume over streams. The generated code passes strict `tsc`.
- **Why**: no new service, image, cgo build or second API to maintain. The protocol is append-only in practice, and libvirt's build enforces it. The hard parts are limits of the protocol itself, so a Go agent would have them too: no per-stream backpressure, so bulk streams get their own connection, and no call cancellation.
- **Access**: one connection to `/run/libvirt/libvirt-sock` works for both the monolithic and the modular daemons. A root peer, such as the orchestrator container, skips polkit. Otherwise the user needs socket-group permissions or a polkit rule. `qemu+ssh` runs the same protocol over `ssh host virt-ssh-helper`.
- **Gaps that would favour a Go agent**: SASL with Kerberos and file-descriptor passing. The spec needs neither.
- **Subset**: about 110 procedures and events for phases 2, 3, 5 and 6. They are listed in section 5 of the research. Effort is about 3 to 4 weeks, close to the Go agent's.
- **Still to confirm on a Linux host with KVM**: the serial-console stream, and polkit from a container.
