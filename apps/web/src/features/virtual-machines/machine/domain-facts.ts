import { deviceOptionLabel } from './devices/xml-device-field-options'
import { child, parseXml, type XmlElement } from './domain-xml'

/** How the domain runs, read from its XML. Missing parts read as null. */
type DomainPlatform = {
  id: string | null
  hypervisor: string | null
  arch: string | null
  machineType: string | null
  emulator: string | null
  firmware: 'uefi' | 'bios' | null
  loader: string | null
  nvram: string | null
  cpuMode: string | null
  features: string[]
  clock: string | null
  partition: string | null
  memoryKiB: number | null
  currentMemoryKiB: number | null
  guestOs: string | null
}

/** The device groups the hardware page shows, in its order. */
export const deviceCategories = [
  'storage',
  'network',
  'display',
  'input',
  'host',
  'serial',
  'controllers',
  'system'
] as const
export type DeviceCategory = (typeof deviceCategories)[number]

/** A device the page shows read-only: its element, a name, what it is and where it sits. */
export type DomainDevice = {
  id: string
  element: string
  category: DeviceCategory
  name: string
  type: string | null
  detail: string | null
  address: string | null
}

export type DomainFacts = {
  platform: DomainPlatform
  devices: DomainDevice[]
  /** Bus addresses by disk target and by interface MAC, for the editable rows. */
  addresses: { disks: Record<string, string>; interfaces: Record<string, string> }
}

const attribute = (element: XmlElement | undefined, name: string) => {
  const value = element?.attributes[name]
  return value === undefined || value === '' ? null : value
}

const textOf = (element: XmlElement | undefined) => (element && element.text !== '' ? element.text : null)

const kib = (element: XmlElement | undefined) => {
  const value = textOf(element)
  if (value === null || !/^\d+$/.test(value)) return null
  const unit = (attribute(element, 'unit') ?? 'KiB').toLowerCase()
  const factor: Record<string, number> = {
    b: 1 / 1024,
    bytes: 1 / 1024,
    k: 1,
    kib: 1,
    m: 1024,
    mib: 1024,
    g: 1024 ** 2,
    gib: 1024 ** 2
  }
  return factor[unit] === undefined ? null : Math.round(Number(value) * factor[unit])
}

const hex = (value: string | null, width: number) =>
  value === null ? null : Number.parseInt(value, 16).toString(16).padStart(width, '0')

/** A device address in the short form libvirt tools print. */
export const formatDeviceAddress = (attributes: Record<string, string> | undefined): string | null => {
  if (!attributes) return null
  const value = (name: string) => attributes[name] || null
  const type = value('type')
  if (type === 'pci') {
    const [domain, bus, slot, fn] = [
      hex(value('domain'), 4),
      hex(value('bus'), 2),
      hex(value('slot'), 2),
      hex(value('function'), 1)
    ]
    return `PCI ${domain ?? '0000'}:${bus ?? '00'}:${slot ?? '00'}.${fn ?? '0'}`
  }
  if (type === 'drive')
    return `Drive ${['controller', 'bus', 'target', 'unit'].map(key => value(key) ?? '0').join(':')}`
  if (type === 'usb') return `USB ${value('bus') ?? '0'}-${value('port') ?? '?'}`
  if (type === 'virtio-serial')
    return `VirtIO-serial ${['controller', 'bus', 'port'].map(key => value(key) ?? '0').join(':')}`
  return type ? deviceOptionLabel(type) : null
}

const addressText = (address: XmlElement | undefined) => formatDeviceAddress(address?.attributes)

const platformOf = (domain: XmlElement): DomainPlatform => {
  const os = child(domain, 'os')
  const osType = child(os, 'type')
  const loader = child(os, 'loader')
  const features = child(domain, 'features')
  const metadata = child(domain, 'metadata')
  const libosinfo = metadata?.children.find(
    element => element.name.endsWith(':libosinfo') || element.name === 'libosinfo'
  )
  const guestOs = libosinfo?.children.find(element => element.name.endsWith(':os') || element.name === 'os')
  const firmwareAttribute = attribute(os, 'firmware')
  let firmware: DomainPlatform['firmware'] = null
  if (firmwareAttribute === 'efi' || attribute(loader, 'type') === 'pflash') firmware = 'uefi'
  else if (firmwareAttribute === 'bios' || os) firmware = 'bios'
  return {
    id: attribute(domain, 'id'),
    hypervisor: attribute(domain, 'type'),
    arch: attribute(osType, 'arch'),
    machineType: attribute(osType, 'machine'),
    emulator: textOf(child(child(domain, 'devices'), 'emulator')),
    firmware,
    loader: textOf(loader),
    nvram: textOf(child(os, 'nvram')),
    cpuMode: attribute(child(domain, 'cpu'), 'mode'),
    features: features?.children.map(feature => feature.name) ?? [],
    clock: attribute(child(domain, 'clock'), 'offset'),
    partition: textOf(child(child(domain, 'resource'), 'partition')),
    memoryKiB: kib(child(domain, 'memory')),
    currentMemoryKiB: kib(child(domain, 'currentMemory')),
    guestOs: attribute(guestOs, 'id')
  }
}

const sourceText = (source: XmlElement | undefined) =>
  attribute(source, 'path') ?? attribute(source, 'dir') ?? attribute(source, 'file') ?? attribute(source, 'mode')

export const describeDomainDevice = (
  element: XmlElement,
  index: number
): Omit<DomainDevice, 'id' | 'address' | 'element'> | null => {
  const type = attribute(element, 'type')
  const model = attribute(element, 'model')
  const target = child(element, 'target')
  switch (element.name) {
    case 'filesystem':
      return {
        category: 'storage',
        name: attribute(target, 'dir') ?? `filesystem${index}`,
        type: attribute(child(element, 'driver'), 'type') ?? type,
        detail: sourceText(child(element, 'source'))
      }
    case 'vsock':
      return { category: 'network', name: 'vsock', type: model, detail: attribute(child(element, 'cid'), 'address') }
    case 'video': {
      const videoModel = child(element, 'model')
      const vram = attribute(videoModel, 'vram')
      const heads = attribute(videoModel, 'heads')
      return {
        category: 'display',
        name: `video${index}`,
        type: attribute(videoModel, 'type'),
        detail: [vram ? `vram ${vram} KiB` : null, heads ? `heads ${heads}` : null].filter(Boolean).join(' · ') || null
      }
    }
    case 'input':
      return {
        category: 'input',
        name: type ? deviceOptionLabel(type) : 'Input',
        type: attribute(element, 'bus'),
        detail: null
      }
    case 'sound':
      return { category: 'input', name: 'sound', type: model, detail: null }
    case 'audio':
      return { category: 'input', name: 'audio', type, detail: null }
    case 'hostdev': {
      const source = child(element, 'source')
      const vendor = attribute(child(source, 'vendor'), 'id')
      const product = attribute(child(source, 'product'), 'id')
      return {
        category: 'host',
        name: type ? `${deviceOptionLabel(type)} host device` : 'Host device',
        type: attribute(element, 'mode'),
        detail: vendor && product ? `${vendor}:${product}` : addressText(child(source, 'address'))
      }
    }
    case 'redirdev':
      return { category: 'host', name: 'USB redirection', type, detail: attribute(element, 'bus') }
    case 'smartcard':
      return { category: 'host', name: 'smartcard', type: attribute(element, 'mode'), detail: type }
    case 'serial':
    case 'parallel':
    case 'console':
    case 'channel':
      return {
        category: 'serial',
        name: attribute(target, 'name') ?? `${element.name}${attribute(target, 'port') ?? ''}`,
        type: [element.name, attribute(target, 'type')].filter(Boolean).join(' · '),
        detail: type === 'pty' ? 'pty' : (sourceText(child(element, 'source')) ?? type)
      }
    case 'controller':
      return {
        category: 'controllers',
        name: `${type ? deviceOptionLabel(type) : 'Controller'} ${attribute(element, 'index') ?? ''}`.trim(),
        type: model,
        detail: null
      }
    case 'tpm':
      return { category: 'system', name: 'TPM', type: model, detail: attribute(child(element, 'backend'), 'type') }
    case 'rng':
      return { category: 'system', name: 'RNG', type: model, detail: textOf(child(element, 'backend')) }
    case 'watchdog':
      return { category: 'system', name: 'watchdog', type: model, detail: attribute(element, 'action') }
    case 'panic':
      return { category: 'system', name: 'panic notifier', type: model, detail: null }
    case 'memballoon':
      return { category: 'system', name: 'memory balloon', type: model, detail: null }
    case 'iommu':
      return { category: 'system', name: 'IOMMU', type: model, detail: null }
    default:
      return null
  }
}

/** Reads a machine's platform and every device the definition editor does not edit, or null for unreadable XML. */
export const domainFacts = (xml: string): DomainFacts | null => {
  const domain = parseXml(xml)
  if (!domain || domain.name !== 'domain') return null
  const devices = child(domain, 'devices')
  const counts = new Map<string, number>()
  const readOnly: DomainDevice[] = []
  const addresses: DomainFacts['addresses'] = { disks: {}, interfaces: {} }
  for (const element of devices?.children ?? []) {
    const address = addressText(child(element, 'address'))
    if (element.name === 'disk') {
      const target = attribute(child(element, 'target'), 'dev')
      if (target && address) addresses.disks[target] = address
      continue
    }
    if (element.name === 'interface') {
      const mac = attribute(child(element, 'mac'), 'address')
      if (mac && address) addresses.interfaces[mac.toLowerCase()] = address
      continue
    }
    const index = counts.get(element.name) ?? 0
    counts.set(element.name, index + 1)
    const device = describeDomainDevice(element, index)
    if (device) readOnly.push({ ...device, id: `${element.name}:${index}`, element: element.name, address })
  }
  return { platform: platformOf(domain), devices: readOnly, addresses }
}

/** The machine's devices counted by category, for the overview. */
export const deviceCountsByCategory = (devices: readonly Pick<DomainDevice, 'category'>[]) => {
  const counts = Object.fromEntries(deviceCategories.map(category => [category, 0])) as Record<DeviceCategory, number>
  for (const device of devices) counts[device.category] += 1
  return counts
}
