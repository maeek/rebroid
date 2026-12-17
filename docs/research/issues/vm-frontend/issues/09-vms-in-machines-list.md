# VMs in the Machines list

Status: ready-for-agent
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
