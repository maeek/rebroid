# Spike: XML edits keep everything Rebroid didn't change

Status: needs-triage
Type: research
Blocked by: none

Spec: ../spec.md (phase 5). Decision: ADR-0004. The XML is the source of truth and Rebroid keeps no copy of settings.

The approach is decided. Rebroid edits through libvirt's targeted calls where they exist (vCPUs, memory, device update). Otherwise it reads the live XML, changes only the edited elements and defines it back. This spike checks that the approach holds up:

- **Round trip with the chosen parser.** Define a VM in virt-manager, then edit its name, memory, a disk and a NIC through a prototype. Confirm that `virsh dumpxml` differs only in the edited elements. That covers virt-manager's metadata, unknown elements, attribute order and, where possible, comments.
- **Concurrent edits.** When a VM is changed outside Rebroid between Rebroid's read and its define, decide how Rebroid notices and refuses rather than overwriting the other change.
- **Targeted calls.** List which edits have a targeted call and which need a full define.

Done when the findings and the conflict rule are written under `## Answer`.
