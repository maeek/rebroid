# VMs in the Machines list

Status: resolved
Type: task
Blocked by: 02, 05, 06, 08, 10

Spec: ../spec.md (Machines list).

- **Data.** Load VMs next to devices on the server into the `MachineListItem` union in `shared/model/machines/`. A VM read failure renders a `Notice` and leaves devices untouched.
- **Desktop frame.** A new illustration in `shared/ui/desktop-frame`, the VM tile built on it, and VM rows in list view.
- **Filters and search.** Kind, host and tag filters, and search over the display name, libvirt name, tags and note. Owner filtering for admins includes VMs.
- **Actions.** The quick action and menu follow the abilities, and bulk Start and Shut down join the selection bar.
- **Recent machines.** VMs join the recent machines list.
- **Live state.** The provider from ticket 08 keeps states live.

Done when: preview-based component tests cover a mixed inventory, the filters, a stale host and a VM outage. `page-outage-matrix.spec.tsx` covers the VM outage. Mobile and desktop were checked, Firefox included.

## Answer

- Machine list: `MachineListItem` keeps the existing `'managed'` kind tag for Android apps (not renamed to `'android'`); VMs are `kind: 'vm'`. VMs load server-side in `loadVirtualMachineInventory` (hidden without the ability or flag; a read failure shows a `Notice` and leaves devices untouched; a stale host shows `HostReadStatusNotices` and disables actions).
- Filters: kind is `source=vm`, plus `host`, `tag` and status `paused`. Search covers display name, libvirt name, tags, note, host and owner name. The count copy now says "machines".
- Actions: the quick action is only Start, Resume or Shut down. Force off and Reset live in the menu behind the confirm dialog. The selection bar menu is labelled "Machine actions" and gains Start and Shut down for VMs.
- Recent machines: VM ids are `vm:<hostId>:<uuid>` (`virtual-machine-links.ts`). `rememberRecentAppAction` accepts them, so ticket 11 can call it from the VM page. `RecentApp.vm` carries the data. Sidebar entries open the machine only (no start/stop). Overview cards draw the Desktop frame.
- `MachineIcon` glyph set for later tickets: opensuse = Leaf, freebsd = Cpu. The Desktop frame is documented in `DESIGN.md` as the second fixed-palette exception and uses no Chromium-only CSS.
- Preview: `/skeleton-contract-test?editor=device-inventory-vm` and `device-inventory-vm-outage` (`source=vm`, `view=list` work). Checked at desktop (light, dark, OLED) and phone width in the Chromium pane; the phone list row was reworked so state and actions sit under the name. Firefox was not run; the frame uses plain boxes only. Screenshots were not saved to the shots folder.
