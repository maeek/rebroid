# 13: VM live performance

**What to build:** The VM overview shows live CPU, memory, disk and network readings like the container inspect page, from libvirt domain statistics (what virt-manager shows). Add the orchestrator route and the live charts.

**Blocked by:** 11

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Orchestrator exposes domain statistics for running machines
- [ ] Overview shows live charts in the container-inspect style
- [ ] Stopped or unreachable machines show an explanatory empty state
- [ ] Answer records which statistics libvirt provides
