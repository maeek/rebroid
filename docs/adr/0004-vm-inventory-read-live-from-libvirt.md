# VM inventory and configuration live in libvirt

Rebroid stores no copy of **Virtual machines**, networks, pools or volumes, and none of their settings.
For reads it holds an in-memory snapshot per **Host**.
The snapshot is built from libvirt, kept current by libvirt's events, and rebuilt in full after every (re)connect.
For edits Rebroid reads the live XML, or uses libvirt's targeted calls (vCPUs, memory, device update) where they exist, changes only what the edit touches, and defines the result back.
Rebroid stores only its own data about a machine, keyed by host and libvirt UUID: its owner, tags, notes, display name, icon, color and console settings such as the guest's keyboard layout.
The display name, icon and color describe how Rebroid shows the machine, and the keyboard layout describes the guest; none is libvirt configuration.

Devices work the opposite way: their list and detail reads use stored state and reconcile Docker explicitly. libvirt is the source of truth and is edited outside Rebroid by virt-manager, virsh and scripts.
A stored copy would drift, and reconciling it would duplicate what libvirt already does.
Reads are cheap, and events say exactly what changed.
Because nothing is duplicated, changes made outside Rebroid to elements it doesn't edit can't conflict with Rebroid.

## Consequences

- While a host is unreachable, reads for that host return its last snapshot, marked stale with the time it was last current.
  Before the first connect after the orchestrator starts, there is no snapshot, and reads say so instead of returning an empty list.
- Writes, such as lifecycle actions and edits, always go to libvirt and are never answered from the snapshot.
- Rebroid's rows for a UUID that libvirt no longer reports are kept for a grace period instead of being deleted at once.
  This way an undefine and redefine done outside Rebroid doesn't lose its owner, tags or notes.
- A backup of Rebroid holds the definitions of machines, networks and pools as files (since 2026-12-30).
  That is an export for people whose host is lost, and not a stored copy: Rebroid never reads them back, and a restore doesn't apply them.
