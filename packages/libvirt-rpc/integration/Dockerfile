# A libvirt daemon for the integration suite, built from the pinned release
# (libvirt-release.json) without KVM: the test driver, the storage driver with
# directory pools, the remote driver and virsh. The suite passes the release's
# version, URL and SHA-256 as build arguments.
FROM docker.io/library/debian:trixie-slim

ARG LIBVIRT_VERSION
ARG LIBVIRT_URL
ARG LIBVIRT_SHA256

RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    ca-certificates curl xz-utils gcc meson ninja-build pkg-config python3 \
    python3-docutils xsltproc libxml2-utils libglib2.0-dev libxml2-dev \
    libgnutls28-dev libtirpc-dev libnl-3-dev libnl-route-3-dev libjson-c-dev \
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
    -Dlogin_shell=disabled -Dwireshark_dissector=disabled -Dssh_proxy=disabled \
    -Ddriver_libvirtd=enabled -Ddriver_remote=enabled -Ddriver_test=enabled \
    -Ddriver_storage=enabled -Dstorage_dir=enabled \
    -Ddriver_qemu=disabled -Ddriver_lxc=disabled -Ddriver_ch=disabled \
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
  && ninja -C build install \
  && cd / && rm -rf /tmp/libvirt.tar.xz "/tmp/libvirt-${LIBVIRT_VERSION}" \
  && echo /usr/lib64 > /etc/ld.so.conf.d/libvirt-lib64.conf \
  && ldconfig

COPY libvirtd.conf /etc/libvirt/libvirtd.conf
COPY start-daemon.sh /usr/local/bin/start-daemon

# start-daemon waits until the suite has copied throwaway TLS certificates in.
CMD ["start-daemon"]
