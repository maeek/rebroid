# Hosts admin

Status: ready-for-agent
Type: task
Blocked by: 08

Spec: ../spec.md (Administration → Virtual machines: Hosts, Host page).

- **Layout.** A `virtual-machines` admin layout with `requireAdmin()`.
- **Hosts list.** `/virtual-machines/hosts`, a DataGrid with `fillPage` and a State column. It is reachable with the flag off, and shows a `Notice` when the flag is off.
- **Add host.** A `ResponsiveDialog` in two steps: the form, then the key with the `authorized_keys` line, the `from=` field, the `sshd_config` block, copy buttons, and "waiting for first connection" fed by the stream.
- **Host page.** `/virtual-machines/hosts/[hostId]` with:
  - Status, including the host-key-changed `Notice` with fingerprints and Accept, and `key_unavailable` with Generate new key;
  - Connection (edit), Access key (with Re-key), Console, links, and Remove.
  - The local host is read-only.
- **Server Actions:** `createHost`, `updateHost`, `acceptHostKey`, `rekeyHost` and `removeHost`, admin only.

Done when: component tests cover both add steps, each host state, the local host's read-only view, and the remove confirmation. Action specs cover admin-only access and the 503 `key_unavailable` answer.
