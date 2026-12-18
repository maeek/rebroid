# 17: VM define and device edit API

**What to build:** The orchestrator can change a machine's definition safely: validated XML updates, per-device add, edit and remove, and resource changes, with clear errors and the owner's permissions. Redefinition applies through libvirt for persistent machines.

**Blocked by:** 16

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Device and resource changes are validated before applying
- [ ] Per-device XML edits supported
- [ ] Errors map to safe public results
- [ ] Tests run against the in-memory libvirt
- [ ] OpenAPI contract regenerated
