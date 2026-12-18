# 17: VM define and device edit API

**What to build:** The orchestrator can change a machine's definition safely: validated XML updates, per-device add, edit and remove, and resource changes, with clear errors and the owner's permissions. Redefinition applies through libvirt for persistent machines.

**Blocked by:** 16

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Device and resource changes are validated before applying
- [x] Per-device XML edits supported
- [x] Errors map to safe public results
- [x] Tests run against the in-memory libvirt
- [x] OpenAPI contract regenerated

## Answer

Implemented as decided in ticket 16. Backend: `MachineDefinitionController` / `MachineDefinitionService` (orchestrator `virtual-machines/definition`), libvirt adapter `LibvirtMachineDefinitionService` (`domainGetXmlDesc` with `INACTIVE|SECURE`, one `domainDefineXmlFlags` with flag 0; both procedures were already in `scripts/allowlist.txt`, so the generated protocol is unchanged), pure XML policy in `libvirt/xml/machine-definition-xml.ts` (xmldom DOM; DOCTYPE/entities refused; values only reach the document through attributes and text, so they are escaped; field rules validate before any write), and an in-memory fake (`InMemoryLibvirt.definitionPort`) that edits a stored XML with the same policy and updates the inventory. Targeted tests: orchestrator `machine-definition-xml.spec.ts`, `libvirt-machine-definition.service.spec.ts`, `machine-definition.controller.spec.ts`; web `machine-definition-actions.spec.ts`, `machine-definition-errors.spec.ts`.

**Read.** `GET /virtual-machines/hosts/:hostId/machines/:uuid/definition` (orchestrator), BFF `GET /api/bff/virtual-machines/machines/:hostId/:uuid/definition`, server read `readMachineDefinition(hostId, uuid)` (needs `viewBackendDetails`). Returns `VirtualMachineDefinition`:

```
{ revision, resources: { vcpus, memoryMiB }, persistent, running,
  devices: [{ id, kind: 'disk'|'interface'|'graphics', summary, fields, xml }] }
```

- `revision` is the sha256 of the stored definition (inactive XML), so any change, inside or outside Rebroid, changes it.
- `id`: `disk:<target>`, `interface:<mac>` (lower case), `graphics:<index>`. `xml` is the device's own fragment; a graphics `passwd` never leaves the server (it is kept on the stored definition when a fragment omits it).
- `fields` always holds every field of the kind, null where it does not apply. Disk: `device` (`disk`|`cdrom`), `target` (`vd|sd|hd|xvd` + letters), `bus` (`virtio|sata|scsi|ide|usb`|null), `format` (`qcow2|raw`|null), `sourceType` (`file|volume|none`), `file` (absolute path), `pool`, `volume`, `readOnly`. Interface: `mac`, `sourceType` (`network|bridge`), `network`, `bridge`, `model` (`virtio|e1000e|e1000|rtl8139`|null). Graphics: `type` (`vnc|spice`), `listen` (`address|socket|none`), `address` (IP literal), `port` (1024-65535, null = automatic). A value `other` (for example a block-device disk source, a floppy, a `direct` interface) can be read and kept but not set; such a device is still editable through its other fields or XML.
- A transient machine (`persistent: false`) reads from its live XML and cannot be edited.

**Write.** Server Action `updateVirtualMachineDefinitionAction(hostId, uuid, change)` (permission `editDetails`) -> `PATCH .../definition`:

```
change = { expectedRevision, resources?: { vcpus, memoryMiB },
           devices: [ { op: 'add', id?: draftName, kind, fields? | xml? }
                    | { op: 'update', id, fields? | xml? }
                    | { op: 'remove', id } ] }
```

- Ids in `update`/`remove` are those of the read. For `add`, `id` is only a draft name that errors refer to (`new:<index>` without one); the real id appears in the returned devices. An `add` starts from the kind's defaults (disk: virtio qcow2 file; interface: network `default`, virtio, MAC generated as `52:54:00:xx:xx:xx`; graphics: VNC on 127.0.0.1, automatic port). `fields` is partial on update. `target` (disk) and `mac` (interface) are set on add and are `immutable` afterwards. `fields` and `xml` are mutually exclusive; `xml` replaces the whole device, must keep its element name and id (`kind_changed`, `id_changed`) and is at most 16 KiB.
- The whole change is validated against the current definition and applied as one redefine, or not at all. At most 64 operations. Resource ranges: 1-512 vCPUs, 16-4194304 MiB.
- Success: `VirtualMachineDefinitionUpdate` = the definition read again plus `appliesAt`: `next-start` (machine runs; Rebroid never restarts it; the stored definition applies at the next start) or `already` (shut off or nothing changed).
- Refused parts: HTTP 422 `definition_invalid`. The action result is `ok: false` with `error.code === 'validation'` and `error.fieldErrors` keyed by `definitionErrorKey(deviceId, field)` from `@/shared/model/virtual-machines/machine-definition-errors`: `<deviceId>/<field>`, `<deviceId>/` for a whole device, `/vcpus` or `/memoryMiB` for resources, `/` for the whole change (use `parseDefinitionErrorKey`). Each value lists codes: `required | invalid | duplicate | immutable | unsupported | not_found | limit | xml_invalid | kind_changed | id_changed | rejected` (`rejected`: the host refused the definition; its message is never returned). Draft names from `add` are the device ids in the keys. All problems are reported in one answer.
- Stale `expectedRevision`: HTTP 409 `definition_conflict`, action `error.code === 'conflict'` (reload the definition and re-apply). A restore in progress is also a 409 (`vm_change` admission).
- Not found outside the caller's scope. The write is further restricted to the `all` scope (administrators): a definition can name any file of the host, so an owner-scope account gets 403 `scope_forbidden` even with `editDetails`. Ticket 18 should offer the editor to administrators only (`abilities.editDetails` plus platform admin).
- Audit: one `virtual_machine.edit_definition` entry per attempt (success carries `appliesAt`; a failure carries the code), "Edit virtual machine hardware" in the activity log (en and pl).

Not done here (by design): the UI, and creating disk images or volumes (a disk add only references an existing file or volume).
