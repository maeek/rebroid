# 14: Hardware redesign

**What to build:** Redesign the Hardware subpage so disks, network interfaces, graphics and other devices read clearly as device cards or a structured list. Interfaces may include a small network view like the container network graph if there is enough to show.

**Blocked by:** 11

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] Each device kind has a clear presentation
- [x] Disks and interfaces show the key facts
- [x] Optional network view included or the Answer says why not
- [x] Mobile layout is usable

## Answer

The Hardware section (`HardwareSection` in `features/virtual-machines/admin/raw-machine-sections.tsx`, used by the user machine page's Hardware subpage and the admin machine page) now groups devices as Disks, Network interfaces and Graphics. Each group has an icon, a count badge and a responsive grid of device cards (one column on phones, two on large screens, three on 2xl).

- Disks: target name, with chips for device type, bus and source kind, and a copyable Source field.
- Interfaces: MAC address as the title, with chips for model and attachment kind (network, bridge, direct, other), and a Connected to field.
- Graphics: type as the title, a chip for how it listens, and Address, Port, Socket or Network fields from the listen settings.
- Key facts use `DetailFields` (compact), and the chips use `Badge`, like the container inspect sections.
- Link slots for ticket 15: `HardwareSection` takes optional `renderDiskSource(disk, text)` and `renderAttachmentTarget(attachment, name)`, which replace the plain text in the Source and Connected to fields.
- No network graph: an interface has only a MAC, a model and one network or bridge name, with no addresses, subnets or gateways. The drawing would be a few boxes with a single line each, which the cards already say. Revisit it if the backend reports guest addresses.
- Preview fixture gained a bridge interface and a SPICE device. Verified by targeted tests, typecheck and lint only; no browser check (user rule).
