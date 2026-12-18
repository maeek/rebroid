# 06: Host live resources

**What to build:** Find out what libvirt exposes for the host node (CPU, memory and similar) and show it as a live Resources section on the host page, like the container preview. If nothing useful is exposed, record that in the Answer and show only what exists.

**Blocked by:** 03

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] The Answer records which node statistics libvirt gives and which are used
- [ ] An orchestrator route returns them for a connected host
- [ ] The host page shows live charts or meters following the container preview style
- [ ] The section handles disconnected and local hosts
