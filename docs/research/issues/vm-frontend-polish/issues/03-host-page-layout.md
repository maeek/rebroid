# 03: Host page layout: overview first-class, Connection first

**What to build:** The host page leads with the editable Connection section, then informational sections. The old Status section becomes Overview, built like the container overview with reused components: chips under the name (for example Connected, Local or SSH) following the container status and service health chips, and no duplicated state. The former Console section is reframed as socket information shown like container details, only where the socket provides something useful. Networks and Storage pools stay as links that open those pages filtered by this host. The save and revert bar is glued to the bottom of the screen, not to the Connection section.

**Blocked by:** 01

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Connection section is first, followed by Overview and other info
- [ ] Overview reuses container overview components and chips; state is not repeated
- [ ] Console info is shown as host details or removed if it carries nothing useful
- [ ] Links to Networks and Storage pools carry the host filter and the pages honour it
- [ ] Unsaved-changes bar is fixed to the bottom of the viewport
- [ ] All themes and phone width checked
