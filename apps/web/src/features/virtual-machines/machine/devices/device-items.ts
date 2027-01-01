import { deviceOptionLabel } from './xml-device-field-options'
import type { DeviceFields } from './definition-draft'
import type { DeviceItem } from './device-list'
import type { MachineHardwareLinks } from '../../admin/hardware-links'
import type { VirtualMachineDefinitionDevice, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

type Machine = VirtualMachineDetailRead['machine']
type Disk = NonNullable<Machine['disks']>[number]
type NetworkInterface = NonNullable<Machine['interfaces']>[number]
type Graphics = NonNullable<Machine['graphics']>[number]

/** Looks up a label of `virtualMachines.admin.machine.hardware`. */
export type HardwareLabel = (key: string) => string

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

const listenDetail = (address: string | null, port: number | null | undefined) => {
  if (!address) return port ? `:${port}` : null
  return port ? `${address}:${port}` : address
}

const diskSourceText = (disk: Disk) => {
  const { source } = disk
  if (!source) return null
  const named = [
    source.path,
    source.pool && source.volume ? `${source.pool}/${source.volume}` : source.volume,
    source.name
  ]
  return named.find(value => typeof value === 'string' && value !== '') ?? source.kind
}

export const attachmentTarget = (attachment: NetworkInterface['attachment']) =>
  attachment.network ?? attachment.bridge ?? attachment.device ?? attachment.type ?? null

const graphicsDetail = (listen: Graphics['listen']) =>
  listen.path ?? listen.network ?? listenDetail(listen.address ?? null, listen.port)

/** The devices a machine reports, for the read-only list. */
export const machineDeviceItems = (
  machine: Machine,
  links: MachineHardwareLinks,
  label: HardwareLabel
): DeviceItem[] => [
  ...(machine.disks ?? []).map((disk): DeviceItem => ({
    id: `disk:${disk.target}`,
    group: 'disk',
    name: disk.target,
    mono: true,
    kind: disk.bus
      ? `${label(`device.${disk.device}`)} · ${deviceOptionLabel(disk.bus)}`
      : label(`device.${disk.device}`),
    detail: diskSourceText(disk),
    href: links.disks[disk.target]?.href
  })),
  ...(machine.interfaces ?? []).map((device): DeviceItem => {
    const name = attachmentTarget(device.attachment)
    return {
      id: `interface:${device.mac}`,
      group: 'interface',
      name: device.mac,
      mono: true,
      kind: device.model ? deviceOptionLabel(device.model) : label(`attachmentKind.${device.attachment.kind}`),
      detail: name,
      href: device.attachment.kind === 'network' && name ? links.networks[name] : undefined
    }
  }),
  ...(machine.graphics ?? []).map((device, index): DeviceItem => ({
    id: `graphics:${index}`,
    group: 'graphics',
    name: device.type.toUpperCase(),
    kind: label(`listenKind.${device.listen.kind}`),
    detail: graphicsDetail(device.listen)
  }))
]

/** The row of a device of the stored definition or of one the draft adds, from its fields. */
export const definitionDeviceItem = (
  kind: VirtualMachineDefinitionDevice['kind'],
  fields: DeviceFields,
  links: MachineHardwareLinks,
  label: HardwareLabel,
  fallbackName: string
): Pick<DeviceItem, 'group' | 'name' | 'mono' | 'kind' | 'detail' | 'href'> => {
  if (kind === 'disk') {
    const target = text(fields.target)
    const pool = text(fields.pool)
    const volume = text(fields.volume)
    let detail: string | null = text(fields.file)
    if (fields.sourceType === 'volume') detail = pool && volume ? `${pool}/${volume}` : (volume ?? pool)
    const device = text(fields.device)
    return {
      group: 'disk',
      name: target ?? fallbackName,
      mono: target !== null,
      kind: device ? label(`device.${device}`) : null,
      detail,
      href: target ? links.disks[target]?.href : undefined
    }
  }
  if (kind === 'interface') {
    const network = fields.sourceType === 'network' ? text(fields.network) : null
    const bridge = fields.sourceType === 'bridge' ? text(fields.bridge) : null
    const mac = text(fields.mac)
    const model = text(fields.model)
    return {
      group: 'interface',
      name: mac ?? fallbackName,
      mono: mac !== null,
      kind: model ? deviceOptionLabel(model) : null,
      detail: network ?? bridge,
      href: network ? links.networks[network] : undefined
    }
  }
  const type = text(fields.type)
  const listen = text(fields.listen)
  const port = typeof fields.port === 'number' ? fields.port : null
  return {
    group: 'graphics',
    name: type ? type.toUpperCase() : fallbackName,
    kind: listen ? label(`listenKind.${listen}`) : null,
    detail: fields.listen === 'address' ? listenDetail(text(fields.address), port) : null
  }
}
