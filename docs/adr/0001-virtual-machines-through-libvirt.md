# Virtual machines are managed through libvirt

Rebroid manages **Virtual machines** (Linux, Windows and other desktop operating systems) through libvirt with QEMU/KVM, not by running QEMU itself. We want a virt-manager-like feature set (persistent definitions, virtual networks, storage pools and volumes, snapshots, hotplug, per-VM confinement) and libvirt already provides it, so Rebroid stays a client and does not grow its own hypervisor management layer. Machines defined in virt-manager or `virsh` appear in Rebroid and the reverse, because they all read the same libvirt state.

## Considered Options

- **QEMU started by Rebroid, one container per VM** (the KubeVirt and dockur/windows approach). It would reuse Rebroid's Docker networking, volumes, firewall and backups, but Rebroid would then have to rebuild libvirt's networks, storage, snapshots and definitions itself, and nothing else could manage the VMs.
- **Incus or Proxmox APIs.** Clean REST APIs, but each is a separate platform to install and adopt. Proxmox is a whole operating system. They may be added later as further **Backends**.

## Consequences

- The **Host** needs KVM and libvirtd outside Rebroid's Compose stack. Access to the libvirt system socket is root-equivalent, like the Docker socket.
- Virtual machines use libvirt networks, storage pools and its own firewall rules (`nwfilter`), not the Docker networks, volumes and firewall agent that **Managed devices** use.
- Rebroid edits libvirt XML by changing only the elements it owns and keeping everything else, so machines tuned in virt-manager survive edits made in Rebroid.
