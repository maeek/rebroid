# 08: Machine page header and breadcrumbs

**What to build:** The machine page header shows a status chip instead of the filler description, has a Refresh button, and the breadcrumbs keep the Virtual machines part of the path.

**Blocked by:** 01

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Header chip shows state at a glance and follows the shared state badge
- [x] Refresh button reloads the machine
- [x] Breadcrumbs include Virtual machines
- [x] No filler description remains

## Answer

The admin raw machine page header shows the shared state badge in place of the "Libvirt facts and lifecycle" description (removed from both locales) and a Refresh button in the breadcrumb row. Its breadcrumbs read Virtual machines > Machines > name. The user machine page keeps its header chip and now has the same Refresh button and a desktop trail of Virtual machines > name, through new optional `breadcrumbs` and `refresh` on the machine layout identity.
