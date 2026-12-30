# XML fixtures

These documents are hand-written.
None was captured from a live libvirt host: they follow what `virt-manager`, `virt-install`, `virsh` and libvirt's own network and pool formatters write (element names, attribute names, ordering, `unit` attributes, runtime-only `id`, `alias`, `address` and `index` entries), but nothing here proves it byte for byte.
Replace a file with a real capture (`virsh dumpxml`, `net-dumpxml`, `pool-dumpxml`, `vol-dumpxml`) whenever one is available, and say so here.
A verification run on a Linux host is the natural time.

- `machines/virt-manager-linux-uefi.xml`: a virt-manager Fedora guest on q35 with UEFI firmware (Secure Boot capable, keys not enrolled), SPICE, a virtio qcow2 disk, an ISO and an empty CD drive.
- `machines/virsh-bios.xml`: a `virt-install`-style BIOS guest with a block disk, a pool volume, an RBD network disk, bridge, direct and user interfaces, and VNC and SPICE (socket) and unlistened graphics.
- `machines/windows-11-tpm-secure-boot.xml`: a Windows 11 guest with `tpm-crb` TPM 2.0, Secure Boot with enrolled keys, Hyper-V enlightenments, a SATA disk and a VNC device that listens on a network.
- `machines/transient.xml`: a running transient guest (it has an `id`; transience itself comes from the API, not the XML).
- `machines/malformed.xml`: an unclosed element and a missing root close, as a truncated document would look.
- `machines/hostile-entities.xml`: a document type declaration with nested and external entities.
  The parser must refuse it without expanding anything.
- `networks/*.xml`: one network per forward mode (`nat`, `route`, `open`, `bridge`, `private`, `vepa`, `passthrough`, `hostdev`) and an isolated one with IPv4 and IPv6.
- `pools/*.xml`: one pool per type (`dir`, `fs`, `netfs`, `logical`, `disk`, `iscsi`, `scsi`, `mpath`, `rbd`, `gluster`, `zfs`).
- `volumes/*.xml`: a qcow2 image, an ISO and a block volume without a format.
