// Suggestions from libvirt's domain XML reference (https://libvirt.org/formatdomain.html).
// The domain's hypervisor, architecture and version determine which values it accepts.
const yesNo = ['yes', 'no']
const onOff = ['on', 'off']
const characterDevices = [
  'pty',
  'dev',
  'file',
  'pipe',
  'unix',
  'tcp',
  'udp',
  'stdio',
  'null',
  'vc',
  'spicevmc',
  'spiceport',
  'nmdm',
  'qemu-vdagent',
  'dbus'
]
const videoMemory = [4096, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576].map(String)

export const kibibyteFields = new Set([
  'video.model.ram',
  'video.model.vram',
  'video.model.vgamem',
  'video.model.vram64'
])

const choices: Record<string, string[]> = {
  'input.type': ['mouse', 'tablet', 'keyboard', 'passthrough', 'evdev'],
  'input.bus': ['ps2', 'usb', 'virtio', 'xen'],
  'sound.model': ['ich9', 'ich6', 'ac97', 'es1370', 'sb16', 'pcspk', 'usb', 'virtio'],
  'sound.codec.type': ['duplex', 'micro', 'output'],
  'audio.type': ['none', 'alsa', 'coreaudio', 'dbus', 'jack', 'oss', 'pipewire', 'pulseaudio', 'sdl', 'spice', 'file'],
  'controller.type': ['ide', 'fdc', 'scsi', 'sata', 'usb', 'ccid', 'virtio-serial', 'pci', 'xenbus', 'isa'],
  'controller.model': [
    'virtio-scsi',
    'virtio-transitional',
    'virtio-non-transitional',
    'lsilogic',
    'lsisas1068',
    'lsisas1078',
    'qemu-xhci',
    'nec-xhci',
    'ehci',
    'ich9-ehci1',
    'ich9-uhci1',
    'ich9-uhci2',
    'ich9-uhci3',
    'pci-root',
    'pcie-root',
    'pci-bridge',
    'pcie-root-port',
    'pcie-switch-upstream-port',
    'pcie-switch-downstream-port',
    'dmi-to-pci-bridge',
    'pcie-to-pci-bridge'
  ],
  'video.model.type': ['virtio', 'qxl', 'vga', 'bochs', 'cirrus', 'ramfb', 'vmvga', 'gop', 'xen', 'vbox', 'none'],
  'video.model.heads': ['1', '2', '3', '4'],
  'video.model.primary': yesNo,
  'video.model.acceleration.accel3d': yesNo,
  'video.model.acceleration.accel2d': yesNo,
  'video.model.blob': onOff,
  'video.model.edid': onOff,
  'video.model.vgaconf': ['io', 'on', 'off'],
  'video.driver.name': ['qemu', 'vhostuser'],
  'watchdog.model': ['i6300esb', 'ib700', 'diag288', 'itco'],
  'watchdog.action': ['reset', 'shutdown', 'poweroff', 'pause', 'dump', 'none', 'inject-nmi'],
  'tpm.model': ['tpm-crb', 'tpm-tis', 'tpm-spapr', 'spapr-tpm-proxy'],
  'tpm.backend.type': ['emulator', 'passthrough', 'external'],
  'tpm.backend.version': ['1.2', '2.0'],
  'serial.type': characterDevices,
  'parallel.type': characterDevices,
  'console.type': characterDevices,
  'channel.type': characterDevices,
  'channel.target.type': ['virtio', 'guestfwd', 'xen'],
  'console.target.type': ['serial', 'virtio', 'xen', 'uml', 'lxc', 'openvz', 'sclp', 'sclplm'],
  'channel.target.name': ['org.qemu.guest_agent.0', 'com.redhat.spice.0'],
  'filesystem.type': ['mount', 'block', 'file', 'template', 'ram', 'bind'],
  'filesystem.accessmode': ['passthrough', 'mapped', 'squash'],
  'filesystem.driver.type': ['path', 'handle', 'loop', 'nbd', 'virtiofs'],
  'hostdev.mode': ['subsystem', 'capabilities'],
  'hostdev.type': ['usb', 'pci', 'scsi', 'scsi_host', 'mdev', 'storage', 'misc', 'net'],
  'hostdev.model': ['vfio-pci', 'vfio-ccw', 'vfio-ap'],
  'hostdev.managed': yesNo,
  'smartcard.mode': ['host', 'host-certificates', 'passthrough'],
  'smartcard.type': characterDevices,
  'redirdev.bus': ['usb'],
  'redirdev.type': characterDevices,
  'redirfilter.usbdev.allow': yesNo,
  'rng.model': ['virtio', 'virtio-transitional', 'virtio-non-transitional'],
  'rng.backend.model': ['random', 'egd', 'builtin'],
  'panic.model': ['isa', 'pseries', 'hyperv', 's390', 'pvpanic'],
  'vsock.model': ['virtio', 'virtio-transitional', 'virtio-non-transitional'],
  'vsock.cid.auto': yesNo,
  'hub.type': ['usb'],
  'memballoon.model': ['virtio', 'virtio-transitional', 'virtio-non-transitional', 'xen', 'none'],
  'memory.model': ['dimm', 'nvdimm', 'virtio-pmem', 'virtio-mem', 'sgx-epc'],
  'shmem.model.type': ['ivshmem', 'ivshmem-plain', 'ivshmem-doorbell'],
  'crypto.model': ['virtio'],
  'crypto.type': ['qemu'],
  'crypto.backend.model': ['builtin', 'lkcf'],
  'iommu.model': ['intel', 'virtio', 'amd', 'smmuv3'],
  'pstore.backend': ['acpi-erst']
}

export function deviceFieldOptions(path: string, value: string): string[] {
  if (kibibyteFields.has(path)) return videoMemory
  if (choices[path]) return choices[path]
  if (path.endsWith('.address.type'))
    return [
      'pci',
      'drive',
      'usb',
      'virtio-serial',
      'ccid',
      'spapr-vio',
      'ccw',
      'isa',
      'dimm',
      'virtio-mmio',
      'unassigned'
    ]
  if (['yes', 'no'].includes(value)) return yesNo
  if (['on', 'off'].includes(value)) return onOff
  return []
}

const labels = {
  'video.model.type': 'videoModel',
  'video.model.ram': 'videoRam',
  'video.model.vram': 'videoVram',
  'video.model.vgamem': 'videoVgamem',
  'video.model.vram64': 'videoVram64',
  'video.model.heads': 'videoHeads',
  'video.model.primary': 'videoPrimary',
  'input.type': 'type',
  'input.bus': 'bus'
} as const

type FieldLabel =
  | (typeof labels)[keyof typeof labels]
  | 'addressType'
  | 'addressDomain'
  | 'addressBus'
  | 'addressSlot'
  | 'addressFunction'

export function xmlFieldLabel(path: string): FieldLabel | undefined {
  if (Object.hasOwn(labels, path)) return labels[path as keyof typeof labels]
  const [, element, attribute] = path.split('.')
  if (element === 'address') {
    const addressLabels = {
      type: 'addressType',
      domain: 'addressDomain',
      bus: 'addressBus',
      slot: 'addressSlot',
      function: 'addressFunction'
    } as const
    if (Object.hasOwn(addressLabels, attribute ?? '')) return addressLabels[attribute as keyof typeof addressLabels]
  }
  return undefined
}

/** Presentation only: keep model identifiers and custom values exactly as libvirt supplies them. */
const optionLabels: Record<string, string> = {
  yes: 'Yes',
  no: 'No',
  on: 'On',
  off: 'Off',
  none: 'None',
  mouse: 'Mouse',
  keyboard: 'Keyboard',
  tablet: 'Tablet',
  passthrough: 'Passthrough',
  usb: 'USB',
  pci: 'PCI',
  pcie: 'PCIe',
  'pci-root': 'PCI-root',
  'pcie-root': 'PCIe-root',
  'pcie-root-port': 'PCIe-root-port',
  'pci-bridge': 'PCI-bridge',
  'virtio-serial': 'VirtIO-serial',
  'virtio-scsi': 'VirtIO-SCSI',
  'virtio-mmio': 'VirtIO-MMIO',
  'virtio-transitional': 'VirtIO-transitional',
  'virtio-non-transitional': 'VirtIO-non-transitional',
  virtiofs: 'VirtIOFS',
  'virtio-mem': 'VirtIO-mem',
  'virtio-pmem': 'VirtIO-pmem',
  'vfio-pci': 'VFIO-PCI',
  spicevmc: 'SPICEVMC',
  spiceport: 'SPICEport',
  'isa-serial': 'ISA-serial',
  channel: 'Channel',
  console: 'Console',
  ps2: 'PS/2',
  virtio: 'VirtIO',
  scsi: 'SCSI',
  sata: 'SATA',
  ide: 'IDE',
  isa: 'ISA',
  vga: 'VGA',
  qxl: 'QXL',
  vnc: 'VNC',
  spice: 'SPICE',
  tcp: 'TCP',
  udp: 'UDP',
  pty: 'PTY',
  ccid: 'CCID',
  ccw: 'CCW',
  dimm: 'DIMM',
  nvdimm: 'NVDIMM',
  alsa: 'ALSA',
  oss: 'OSS',
  sdl: 'SDL',
  dbus: 'D-Bus',
  qemu: 'QEMU',
  xen: 'Xen',
  drive: 'Drive',
  file: 'File',
  block: 'Block',
  mount: 'Mount',
  serial: 'Serial',
  parallel: 'Parallel',
  socket: 'Socket',
  address: 'Address',
  emulator: 'Emulator',
  external: 'External',
  subsystem: 'Subsystem',
  capabilities: 'Capabilities',
  reset: 'Reset',
  shutdown: 'Shutdown',
  poweroff: 'Poweroff',
  pause: 'Pause',
  dump: 'Dump',
  random: 'Random',
  builtin: 'Builtin',
  mapped: 'Mapped',
  squash: 'Squash',
  host: 'Host',
  'host-model': 'Host-model',
  'host-passthrough': 'Host-passthrough',
  hd: 'HD',
  cdrom: 'CD-ROM',
  network: 'Network',
  fd: 'FD'
}

export const deviceOptionLabel = (value: string): string =>
  Object.hasOwn(optionLabels, value) ? optionLabels[value] : value

/** A sidebar type may contain multiple libvirt values separated by a middle dot. */
export const deviceTypeLabel = (value: string | null): string | null =>
  value === null ? null : value.split(' · ').map(deviceOptionLabel).join(' · ')
