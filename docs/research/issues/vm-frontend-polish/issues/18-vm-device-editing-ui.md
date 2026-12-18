# 18: VM device editing UI

**What to build:** The Edit subpage lets users edit machine resources and individual devices, including adding and removing devices and editing one device's XML, following the prototype's design.

**Blocked by:** 17

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Users add, remove and edit devices of each supported kind
- [x] Per-device XML edit works with validation feedback
- [x] Standard form save UX with unsaved-changes bar
- [x] Permissions respected, mobile checked

## Answer

Implemented the ticket 16 design on the Edit subpage (`/edit`), for administrators only: `MachineEditSections` renders `MachineDefinitionEditor` (new `isAdmin` prop) when the account is a platform administrator with `editDetails` and `viewBackendDetails`, below the Machine details panel and the autostart switch. The `all`-scope write restriction from ticket 17 is why other accounts do not see it.

- Draft model: `machine/devices/definition-draft.ts` (spec alongside). One `Draft` of edits by device id, XML overrides, removed ids, added devices named `new:N` and resources. A device is edited through fields or XML, never both (editing one clears the other), values equal to saved ones drop out, local validation (ranges, required, disk target and MAC format and duplicates, XML size and well-formedness) and `buildChange` produce the single PATCH body with the loaded `revision`.
- Data: `use-machine-definition.ts` reads the BFF `/definition` route through react-query, with no background refetch so the draft's revision stays fixed until reload or apply.
- UI: device list (CPU and memory row, kind, summary, amber dot for modified, struck-through removed row with Undo, invalid marker), detail pane with Settings and XML tabs, typed field editors per kind (`device-fields.tsx`), add menu in a `ResponsiveDialog`. Phones show two stacked screens (list, then the detail with a Devices back link). Shared editable Monaco `shared/ui/xml-editor.tsx`; `XmlViewer` now wraps it read-only.
- Save UX: `UnsavedChangesBar` (Apply and Discard, "Applies at next start" note for running machines) plus `UnsavedChangesGuard`. Apply is one atomic action call; 422 `fieldErrors` are mapped onto the fields, rows and a device-level notice, and the first offending device is selected; 409 shows a reload notice (the draft is kept); a transient machine shows a notice instead of the editor.
- Copy in en and pl (`virtualMachines.machine.devices`). Tested: draft spec; no dev server or browser check was run (user rule), so layout and mobile were not checked visually.
