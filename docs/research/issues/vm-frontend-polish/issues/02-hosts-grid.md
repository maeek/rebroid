# 02: Hosts grid: filters, selection and actions

**What to build:** The Hosts list gets filters (kind, state and others that fit), checkboxes with bulk actions (enable, disable, reconnect), a context menu and a right-hand row action such as Disconnect or Try now.

**Blocked by:** 01

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Filters by kind and state work and persist in the URL
- [ ] Checkboxes enable bulk enable, disable and reconnect with confirmation where destructive
- [ ] Context menu and row actions offer the same actions
- [ ] Row actions never open a dead menu when a host is unreachable: unavailable actions are disabled with a reason
