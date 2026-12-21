import type { DeviceKind } from './definition-draft'
import type { DeviceCategory } from '../domain-facts'

export type FieldKind = 'disk' | 'interface' | 'graphics'
export const usesFields = (kind: DeviceKind): kind is FieldKind =>
  kind === 'disk' || kind === 'interface' || kind === 'graphics'

export const categories = {
  disk: 'storage',
  interface: 'network',
  graphics: 'display',
  controller: 'controllers',
  filesystem: 'storage',
  input: 'input',
  sound: 'input',
  serial: 'serial',
  parallel: 'serial',
  console: 'serial',
  channel: 'serial',
  hostdev: 'host',
  video: 'display',
  watchdog: 'system',
  smartcard: 'host',
  redirdev: 'host',
  tpm: 'system',
  rng: 'system',
  panic: 'system',
  vsock: 'network',
  audio: 'input',
  hub: 'host',
  redirfilter: 'host',
  shmem: 'system',
  memory: 'system',
  crypto: 'system',
  memballoon: 'system',
  nvram: 'system',
  iommu: 'system',
  pstore: 'system',
  lease: 'storage'
} satisfies Record<DeviceKind, DeviceCategory>

// Empty attributes require host-specific values. Never guess a passthrough address.
export const templates = {
  controller: '<controller type="scsi" model="virtio-scsi"/>',
  filesystem:
    '<filesystem type="mount" accessmode="passthrough"><driver type="virtiofs"/><source dir=""/><target dir="shared"/></filesystem>',
  input: '<input type="tablet" bus="usb"/>',
  sound: '<sound model="ich9"/>',
  serial: '<serial type="pty"/>',
  parallel: '<parallel type="pty"/>',
  console: '<console type="pty"><target type="virtio"/></console>',
  channel: '<channel type="unix"><target type="virtio" name="org.qemu.guest_agent.0"/></channel>',
  hostdev: '<hostdev mode="subsystem" type="usb"><source><vendor id=""/><product id=""/></source></hostdev>',
  video: '<video><model type="virtio" heads="1"/></video>',
  watchdog: '<watchdog model="i6300esb" action="reset"/>',
  smartcard: '<smartcard mode="passthrough" type="spicevmc"/>',
  redirdev: '<redirdev bus="usb" type="spicevmc"/>',
  tpm: '<tpm model="tpm-crb"><backend type="emulator" version="2.0"/></tpm>',
  rng: '<rng model="virtio"><backend model="random">/dev/urandom</backend></rng>',
  panic: '<panic model="isa"/>',
  vsock: '<vsock model="virtio"><cid auto="yes"/></vsock>',
  audio: '<audio id="1" type="none"/>',
  hub: '<hub type="usb"/>',
  redirfilter: '<redirfilter><usbdev class="0x08" allow="no"/><usbdev allow="yes"/></redirfilter>',
  shmem: '<shmem name="shared"><model type="ivshmem-plain"/><size unit="MiB">4</size></shmem>',
  memory: '<memory model="dimm"><target><size unit="MiB">1024</size><node>0</node></target></memory>',
  crypto: '<crypto model="virtio" type="qemu"><backend model="builtin" queues="1"/></crypto>',
  memballoon: '<memballoon model="virtio"><stats period="5"/></memballoon>',
  nvram: '<nvram/>',
  iommu: '<iommu model="intel"/>',
  pstore: '<pstore backend="acpi-erst"><size unit="KiB">64</size></pstore>',
  lease: '<lease><lockspace>default</lockspace><key>machine</key><target path="" offset="0"/></lease>',
  pci: '<hostdev mode="subsystem" type="pci" managed="yes"><source><address domain="0x0000" bus="" slot="" function="0x0"/></source></hostdev>',
  mdev: '<hostdev mode="subsystem" type="mdev" model="vfio-pci"><source><address uuid=""/></source></hostdev>'
} satisfies Record<Exclude<DeviceKind, FieldKind> | 'pci' | 'mdev', string>

export type DeviceChoice = DeviceKind | 'pci' | 'mdev'
export const kindOf = (choice: DeviceChoice): DeviceKind => (choice === 'pci' || choice === 'mdev' ? 'hostdev' : choice)
