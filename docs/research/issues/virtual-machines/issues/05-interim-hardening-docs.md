# Docs: running Rebroid inside a VM

Status: needs-triage
Type: task
Blocked by: none

Spec: ../spec.md (phase 0).

Add a short section to `docs/deployment.md` on running the whole stack in a KVM guest so privileged ReDroid only owns that VM: guest kernel requirements (binder, the iptables modules), nested virtualisation not needed, the trade-offs. Reword the "VM-backed engines aren't supported" lines in `README.md`, `docs/deployment.md` and `docs/compatibility.md` so they clearly mean Docker Desktop and similar.
