# Virtual machines are managed through libvirt

Rebroid manages **Virtual machines** (Linux, Windows and other desktop operating systems) through libvirt with QEMU/KVM, not by running QEMU itself.
We want a virt-manager-like feature set (persistent definitions, virtual networks, storage pools and volumes, snapshots, hotplug, per-VM confinement) and libvirt already provides it, so Rebroid stays a client and does not grow its own hypervisor management layer.
Machines defined in virt-manager or `virsh` appear in Rebroid and the reverse, because they all read the same libvirt state.

Rebroid talks to libvirt with its own TypeScript client of libvirt's RPC protocol, `@rebroid/libvirt-rpc`, generated from libvirt's protocol files. libvirt calls that protocol internal, but its build fails when an existing message changes, because old and new versions of libvirt must understand each other.
(Added 2026-12-22.)

## Considered Options

- **QEMU started by Rebroid, one container per VM** (as some container projects do).
  It would reuse Rebroid's Docker networking, volumes, firewall and backups, but Rebroid would then have to rebuild libvirt's networks, storage, snapshots and definitions itself, and nothing else could manage the VMs.
- **The API of a virtualization platform.** Several have a clean REST API, but each is a separate platform to install and adopt, and some are a whole operating system.
  They may be added later as further **Backends**.
- **A Go service with libvirt's official bindings.** libvirt maintains that client, but it needs a C library in the image, a second API for every operation, event and stream, and one more service to run.
- **The go-libvirt library.** Also a Go service.
  It had no keepalive and no network or storage pool events, and its streams had open deadlock reports.

## Consequences

- The **Host** needs KVM and libvirtd outside Rebroid's Compose stack.
  Access to the libvirt system socket is root-equivalent, like the Docker socket.
- Virtual machines use libvirt networks, storage pools and its own firewall rules (`nwfilter`), not the Docker networks, volumes and firewall agent that **Managed devices** use.
- Rebroid edits libvirt XML by changing only the elements it owns and keeping everything else, so machines tuned in virt-manager survive edits made in Rebroid.
- The RPC client can't sign in with Kerberos and can't receive file descriptors from libvirt.
  Nothing in Rebroid needs either.
  New libvirt calls need the client generated again.
