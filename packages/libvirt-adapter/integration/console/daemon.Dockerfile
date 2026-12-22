# The console harness's libvirt host (seam 2): libvirtd with the QEMU driver at
# the pinned release (packages/libvirt-rpc/libvirt-release.json), QEMU with TCG,
# sshd, and a tiny x86_64 guest (a Debian kernel and a busybox initramfs).
# Build context is this directory; scripts/test-console-integration.mjs passes
# the release's version, URL and SHA-256 as build arguments.
#
# The guest stage is architecture independent on purpose: it downloads the amd64
# kernel and busybox packages whatever the build host is, so the image builds
# natively on arm64 (Apple Silicon under podman) and on amd64 (CI).

FROM docker.io/library/debian:trixie-slim AS guest
ENV DEBIAN_FRONTEND=noninteractive
RUN dpkg --add-architecture amd64 \
  && apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates cpio kmod xz-utils gzip zstd
WORKDIR /build
RUN KERNEL="$(apt-cache depends linux-image-amd64:amd64 | sed -n 's/^ *Depends: \(linux-image-[0-9][^ :]*\).*$/\1/p' | head -n 1)" \
  && test -n "$KERNEL" \
  && apt-get download "$KERNEL:amd64" busybox-static:amd64 \
  && dpkg-deb -x linux-image-*.deb root \
  && dpkg-deb -x busybox-static_*.deb root \
  && ln -s usr/lib root/lib \
  && VERSION="$(ls root/usr/lib/modules)" \
  && depmod -b root "$VERSION" \
  && mkdir -p initramfs/bin initramfs/m initramfs/proc initramfs/sys initramfs/dev /out \
  && cp root/usr/bin/busybox initramfs/bin/busybox \
  && : > initramfs/modules.order \
  && for module in virtio_pci virtio_gpu virtio_console i8042 atkbd; do \
       modprobe -d root -S "$VERSION" --show-depends "$module" 2>/dev/null \
         | sed -n 's/^insmod //p' >> initramfs/modules.order.raw || true; \
     done \
  && awk '!seen[$0]++' initramfs/modules.order.raw > initramfs/modules.paths \
  && while read -r path; do \
       name="$(basename "$path" | sed 's/\.xz$//; s/\.zst$//')"; \
       case "$path" in \
         *.xz) xz -dc "$path" > "initramfs/m/$name" ;; \
         *.zst) zstd -dc "$path" > "initramfs/m/$name" ;; \
         *) cp "$path" "initramfs/m/$name" ;; \
       esac; \
       echo "$name" >> initramfs/modules.order; \
     done < initramfs/modules.paths \
  && rm initramfs/modules.order.raw initramfs/modules.paths \
  && cp root/boot/vmlinuz-* /out/vmlinuz
COPY guest/init initramfs/init
RUN chmod +x initramfs/init \
  && (cd initramfs && find . | cpio --quiet -o -H newc | gzip -9 > /out/initrd.img) \
  && ls -l /out

FROM docker.io/library/debian:trixie-slim AS libvirt-build
ARG LIBVIRT_VERSION
ARG LIBVIRT_URL
ARG LIBVIRT_SHA256
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    ca-certificates curl xz-utils gcc meson ninja-build pkg-config python3 \
    python3-docutils xsltproc libxml2-utils libglib2.0-dev libxml2-dev \
    libgnutls28-dev libtirpc-dev libnl-3-dev libnl-route-3-dev libjson-c-dev \
    libcap-ng-dev \
  && rm -rf /var/lib/apt/lists/*
RUN test -n "${LIBVIRT_VERSION}" && test -n "${LIBVIRT_URL}" && test -n "${LIBVIRT_SHA256}" \
  && curl --fail --silent --show-error --location --output /tmp/libvirt.tar.xz "${LIBVIRT_URL}" \
  && echo "${LIBVIRT_SHA256}  /tmp/libvirt.tar.xz" | sha256sum --check - \
  && tar -xJf /tmp/libvirt.tar.xz -C /tmp \
  && cd "/tmp/libvirt-${LIBVIRT_VERSION}" \
  && meson setup build --prefix=/usr --libdir=lib --sysconfdir=/etc --localstatedir=/var \
    --buildtype=release -Dinit_script=none -Ddocs=disabled -Dtests=disabled \
    -Dnls=disabled -Dexpensive_tests=disabled -Dbash_completion=disabled \
    -Dpolkit=disabled -Dsasl=disabled -Dnss=disabled -Dhost_validate=disabled \
    -Dlogin_shell=disabled -Dwireshark_dissector=disabled -Dssh_proxy=enabled \
    -Ddriver_libvirtd=enabled -Ddriver_remote=enabled -Ddriver_test=enabled \
    -Ddriver_qemu=enabled -Ddriver_storage=enabled -Dstorage_dir=enabled \
    -Dudev=disabled -Dselinux=disabled -Dapparmor=disabled -Dsecdriver_selinux=disabled \
    -Dsecdriver_apparmor=disabled \
    -Ddriver_lxc=disabled -Ddriver_ch=disabled \
    -Ddriver_libxl=disabled -Ddriver_vbox=disabled -Ddriver_esx=disabled \
    -Ddriver_hyperv=disabled -Ddriver_openvz=disabled -Ddriver_vmware=disabled \
    -Ddriver_vz=disabled -Ddriver_bhyve=disabled -Ddriver_secret=disabled \
    -Ddriver_nodedev=disabled -Ddriver_nwfilter=disabled \
    -Ddriver_network=disabled -Ddriver_interface=disabled \
    -Dstorage_fs=disabled -Dstorage_lvm=disabled -Dstorage_iscsi=disabled \
    -Dstorage_iscsi_direct=disabled -Dstorage_mpath=disabled \
    -Dstorage_disk=disabled -Dstorage_rbd=disabled -Dstorage_scsi=disabled \
    -Dstorage_gluster=disabled -Dstorage_zfs=disabled \
    -Dstorage_vstorage=disabled \
  && DESTDIR=/out ninja -C build install

FROM docker.io/library/debian:trixie-slim AS daemon
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    qemu-system-x86 qemu-system-modules-spice openssh-server procps libglib2.0-0 libxml2 libgnutls30 \
    libtirpc3 libnl-3-200 libnl-route-3-200 libjson-c5 libcap-ng0 \
    libyajl2 libnuma1 \
  # libvirt reports the QEMU version of the host's own architecture, so a build
  # host that is not x86_64 needs that emulator too (the guest is always x86_64).
  && if [ "$(dpkg --print-architecture)" != amd64 ]; then \
       apt-get install --yes --no-install-recommends qemu-system-arm; \
     fi \
  && rm -rf /var/lib/apt/lists/*
COPY --from=libvirt-build /out/ /
COPY --from=guest /out/ /opt/console-guest/
COPY libvirtd.conf /etc/libvirt/libvirtd.conf
COPY qemu.conf /etc/libvirt/qemu.conf
COPY sshd_config /etc/ssh/sshd_config.d/10-console-harness.conf
COPY start-daemon.sh /usr/local/bin/start-daemon
# The QEMU driver resolves its build-time default user even when qemu.conf names root.
RUN groupadd --system libvirt-qemu && useradd --system --gid libvirt-qemu --no-create-home --shell /usr/sbin/nologin libvirt-qemu \
  && ldconfig && mkdir -p /run/sshd /etc/rebroid-console /var/run/libvirt /var/lib/libvirt/qemu \
  && ldd /usr/sbin/libvirtd | grep "not found" && exit 1 || true
CMD ["start-daemon"]
