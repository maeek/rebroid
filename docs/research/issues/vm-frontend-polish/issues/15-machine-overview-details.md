# 15: Machine overview details and links

**What to build:** The overview shows console readiness as a Capabilities list (VNC, Keyboard, Clipboard and so on). Adopt happens inline in an empty Owner field. Disk images link to their volume in the pool page and networks link to the network page.

**Blocked by:** 11, 09, 10

**Status:** resolved

Spec: [spec.md](../spec.md)

- [ ] Capabilities list replaces the readiness block
- [ ] Empty owner offers Adopt inline for admins
- [ ] Disk links open the pool's volume
- [ ] Network links open the network page

## Answer

- Capabilities: a property list (VNC, Keyboard, Pointer, Clipboard, Automation, Viewer input) with On / Off / Unavailable badges and the reason underneath replaces the readiness block. It sits on the user machine page overview (for accounts that may use the console), on the Console subpage (with Set up / Restart) and on the admin raw machine page (`console/console-capabilities.tsx`).
- Adopt: an unowned machine's Owner field shows "Unowned" with an inline Adopt button for administrators, on both the user overview and the admin page; the detached buttons are gone (the user page gained the Adopt dialog).
- Links: disks link to their pool page with `?volume=` (the volumes grid opens filtered to that volume); interfaces link to the network page. Matching is by pool name/volume, or by path against pool paths and the volume inventory (`admin/hardware-links.ts`, loaded server-side for administrators only in `hardware-links.server.ts`). With no match or for non-admins the text stays plain. `HardwareSection` takes an optional `links` prop.
- Checked with targeted tests, typecheck and lint only; no browser verification, per the later instruction.
