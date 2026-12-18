# 16: Prototype the VM device editor

**What to build:** A throwaway prototype and decision on how users edit individual devices on the Edit subpage: add, remove and edit devices per kind, edit one device's XML, and edit resources, without a crowded page. The Answer records the chosen design and any state model.

**Blocked by:** 11

**Status:** ready-for-agent
**Type:** prototype

Spec: [spec.md](../spec.md)

- [ ] Prototype covers disk, network, graphics and resources
- [ ] Answer records the decision and rejected options
- [ ] Mobile approach decided

## Answer

Decided from the code and the Docker-page conventions; no browser prototype was run (dev servers are off limits this round), so the layout was not evaluated in screenshots. Treat the choice as a design decision to confirm when ticket 18 lands.

**Recommendation: A, a master list with a detail editor, on `/edit`.**

```
Desktop                                    Phone
+-------------+------------------------+   +------------------------+
| CPU & memory| [Settings | XML]  Revert |   | Devices list           |
| Disk vda  * |  Target  Source image  |   |  CPU & memory          |
| Disk sda    |  Bus     Size          |   |  Disk vda *            |
| Network nic0|                        |   |  [+ Add device]        |
| Graphics vnc|                        |   +--- tap opens a page ---+
| [+ Add]     |              [Remove]  |   | < Devices   Disk vda   |
+-------------+------------------------+   | [Settings | XML]      |
 Pending bar: 2 pending changes [Discard][Apply] (fixed to viewport bottom)
```

- Left list: one row per device with the kind and a one-line summary, an amber dot when modified, a struck-through row for a removed device with undo. "CPU and memory" is the first, non-removable row. An "Add device" menu (disk, network interface, graphics) appends a draft row and selects it.
- Right pane: the selected device with a Settings tab (typed fields) and an XML tab (that device's XML fragment only). Revert and Remove sit in the pane header.
- Only one device is open at a time, so the page never grows with the device count.

**State model.** One client draft over the loaded definition: `edits` by device id, `removed` ids and `added` devices. The list shown is saved devices plus added, minus removed, with edits overlaid. Validation runs per field on change and again server-side on apply. Apply is disabled while any draft device is invalid. A device edited as XML is "XML-managed": its typed fields are read-only until the XML is reverted, and editing a field clears the XML override, so there is a single source of truth per device. Apply is atomic: one request carrying all changes, validated as a whole, applied as one redefine (all or nothing); on failure the draft stays and the error maps to the offending device row. Discard clears the draft. Use the existing unsaved-changes bar (bottom of the viewport) for Apply and Discard; navigating away with a draft asks to confirm.

**Mobile.** The list and the detail become two stacked screens on the same route (list first, tap to open, "Devices" back link), not a sidebar. The add menu is a ResponsiveDialog (bottom Drawer on mobile only, Dialog on desktop).

**Rejected.**
- B, grouped cards expanding inline: the page grows with every open device and long XML makes the pending bar and the list fight for space; it is the crowded design the user wants to avoid.
- C, virt-manager sidebar of kind sections: two navigation levels (kind, then device) for a machine that has a handful of devices; on a phone it degrades to a select, which hides the pending-change dots. A's single flat list gives the same grouping with kind in the row label.
- Editing the whole domain XML as the only path: stays available on `/xml`, but is not per-device or guarded.

**API shape for tickets 17 and 18.**
- Read: the device list as `{ id, kind, summary, fields, xml }`, where `id` is stable (disk target, interface MAC, graphics type or index) and `xml` is the device's own fragment.
- Write: one `PATCH /machines/:hostId/:uuid/definition` with `{ expectedRevision, resources?: { vcpus, memoryMiB }, devices: [{ op: 'add' | 'update' | 'remove', id?, kind, fields? | xml? }] }`. `expectedRevision` is a hash of the current definition, so a concurrent edit is rejected with a conflict instead of overwritten.
- Behaviour: validate the whole change set, build the new domain definition, redefine once. Return `{ revision, devices }` on success or `{ errors: [{ deviceId?, field?, code }] }` with safe public messages; no raw libvirt errors. Persistent machines take effect at next boot; say so in the result for running machines. Permission is `editDetails` as for the Edit tab.
- Ticket 18 builds the list/detail UI and draft state above against this endpoint; XML tab sends `xml` for the device and the server rejects a fragment whose kind or id changes.
