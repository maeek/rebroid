import {
  describeDomainDevice,
  domainFacts,
  formatDeviceAddress,
  type DeviceCategory,
  type DomainFacts
} from '../domain-facts'
import { child } from '../domain-xml'
import {
  effectiveFields,
  isDeviceModified,
  type DeviceFields,
  type DeviceKind,
  type Draft,
  type DraftErrors
} from './definition-draft'
import { categories, usesFields } from './device-catalog'
import { definitionDeviceItem, type HardwareLabel } from './device-items'
import { deviceTypeLabel } from './xml-device-field-options'
import { xmlWellFormed } from './xml-well-formed'
import type { domainXmlOutline } from './domain-xml-outline'
import type { MachineHardwareLinks } from '../../admin/hardware-links'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

/** One row of the hardware navigation: a device of the definition or the draft, or one read from the domain XML. */
export type HardwareRow = {
  id: string
  category: DeviceCategory
  name: string
  /** Names with a code look, such as a disk target or a MAC address. */
  mono?: boolean
  type: string | null
  address: string | null
  detail: string | null
  /** The page of the pool volume or network the detail names. */
  href?: Route
  removed?: boolean
  modified?: boolean
  added?: boolean
  invalid?: boolean
  /** Set for devices the editor changes; read-only rows have none. */
  editable?: boolean
}

/** A device the editor changes, with what the draft does to it. */
export type EditorDevice = {
  id: string
  kind: DeviceKind
  removed: boolean
  row: HardwareRow
  /** What names the device in the review: its source for XML-only kinds, otherwise its row name. */
  reviewName: string
}

export type HardwareRowLabels = {
  /** The name of a device kind, such as "Disk". */
  kind: (kind: DeviceKind) => string
  /** The name of a device the draft adds before it has its own. */
  newDevice: string
  hardware: HardwareLabel
}

const hasErrorsFor = (errors: DraftErrors, id: string) => Object.keys(errors).some(key => key.startsWith(`${id}/`))

/** The MAC address of a saved interface in lower case; null for any other device. */
export const interfaceMac = ({ kind, fields }: VirtualMachineDefinition['devices'][number]) =>
  kind === 'interface' && typeof fields.mac === 'string' ? fields.mac.toLowerCase() : null

/** The bus address the domain XML gives a disk (by target) or an interface (by MAC). */
const factsAddress = (kind: DeviceKind, name: string, facts: DomainFacts | null) => {
  if (!facts) return null
  if (kind === 'disk') return facts.addresses.disks[name] ?? null
  if (kind === 'interface') return facts.addresses.interfaces[name.toLowerCase()] ?? null
  return null
}

const describe = (
  kind: DeviceKind,
  id: string,
  fields: DeviceFields,
  fragment: string | undefined,
  draft: Draft,
  context: { links: MachineHardwareLinks; facts: DomainFacts | null; labels: HardwareRowLabels }
): Pick<HardwareRow, 'name' | 'mono' | 'type' | 'detail' | 'href' | 'address'> => {
  const { labels } = context
  if (usesFields(kind) && draft.xml[id] !== undefined) {
    return { name: labels.kind(kind), type: 'XML', detail: id, address: null }
  }
  if (usesFields(kind)) {
    const item = definitionDeviceItem(kind, fields, context.links, labels.hardware, labels.newDevice)
    return {
      name: item.name,
      mono: item.mono,
      type: deviceTypeLabel(item.kind),
      detail: item.detail,
      href: item.href,
      address: factsAddress(kind, item.name, context.facts)
    }
  }
  const source = draft.xml[id] ?? fragment
  const details =
    source && xmlWellFormed(source)
      ? domainFacts(`<domain><devices>${source}</devices></domain>`)?.devices[0]
      : undefined
  return {
    name: labels.kind(kind),
    type: deviceTypeLabel(details?.type ?? kind),
    detail: details?.detail ?? details?.name ?? id,
    address: details?.address ?? null
  }
}

/** The devices of the stored definition and the draft, in that order, as the editor shows them. */
export const editorDevices = (
  definition: VirtualMachineDefinition,
  draft: Draft,
  errors: DraftErrors,
  context: {
    links: MachineHardwareLinks
    facts: DomainFacts | null
    labels: HardwareRowLabels
    /** Interfaces with a rate limit that cannot be applied, by MAC address in lower case. */
    invalidMacs?: ReadonlySet<string>
  }
): EditorDevice[] => {
  const devices: EditorDevice[] = definition.devices.map(device => {
    const removed = draft.removed.includes(device.id)
    const described = describe(device.kind, device.id, effectiveFields(device, draft), device.xml, draft, context)
    return {
      id: device.id,
      kind: device.kind,
      removed,
      reviewName: usesFields(device.kind) ? described.name : (described.detail ?? described.name),
      row: {
        id: device.id,
        category: categories[device.kind],
        ...described,
        removed,
        modified: isDeviceModified(draft, device.id),
        invalid: hasErrorsFor(errors, device.id) || (context.invalidMacs?.has(interfaceMac(device) ?? '') ?? false),
        editable: true
      }
    }
  })
  for (const added of draft.added) {
    const described = describe(added.kind, added.id, added.fields, added.template, draft, context)
    devices.push({
      id: added.id,
      kind: added.kind,
      removed: false,
      reviewName: usesFields(added.kind) ? described.name : (described.detail ?? described.name),
      row: {
        id: added.id,
        category: categories[added.kind],
        ...described,
        added: true,
        invalid: hasErrorsFor(errors, added.id),
        editable: true
      }
    })
  }
  return devices
}

/** Read-only rows for the devices an owner's editor does not change, from the domain XML. */
export const readOnlyRows = (facts: DomainFacts | null): HardwareRow[] =>
  (facts?.devices ?? []).map(device => ({
    id: device.id,
    category: device.category,
    name: device.name,
    mono: device.category === 'serial' || device.category === 'controllers',
    type: deviceTypeLabel(device.type),
    address: device.address,
    detail: device.detail
  }))

/** The rows of the domain XML editor's outline: one per device element, selectable while the XML parses. */
export const domainXmlRows = (
  outline: NonNullable<ReturnType<typeof domainXmlOutline>>,
  selectable: boolean,
  labels: HardwareRowLabels
): HardwareRow[] =>
  outline.devices.map(({ id, kind, index, element }) => {
    const known = describeDomainDevice(element, index)
    let name = labels.kind(kind)
    let type: string | null = known?.type ?? element.attributes.model ?? element.attributes.type ?? null
    let detail = known?.detail ?? known?.name ?? null
    if (kind === 'disk') {
      name = child(element, 'target')?.attributes.dev ?? name
      const device = element.attributes.device ?? 'disk'
      type = device === 'disk' || device === 'cdrom' ? labels.hardware(`device.${device}`) : device
      const source = child(element, 'source')?.attributes
      detail = source?.file ?? source?.volume ?? null
    } else if (kind === 'interface') {
      name = child(element, 'mac')?.attributes.address ?? name
      type = child(element, 'model')?.attributes.type ?? null
      const source = child(element, 'source')?.attributes
      detail = source?.network ?? source?.bridge ?? null
    } else if (kind === 'graphics') {
      name = element.attributes.type?.toUpperCase() ?? name
      const listen = child(element, 'listen')?.attributes.type
      type = listen ?? (element.attributes.listen ? 'address' : null)
    }
    return {
      id,
      category: categories[kind],
      name,
      mono: kind === 'disk' || kind === 'interface',
      type: deviceTypeLabel(type),
      detail,
      address: formatDeviceAddress(child(element, 'address')?.attributes),
      editable: selectable
    }
  })

/** The rows whose name, type, address or detail contain the filter text. */
export const filterRows = (rows: readonly HardwareRow[], filter: string): HardwareRow[] => {
  const needle = filter.trim().toLowerCase()
  if (needle === '') return [...rows]
  return rows.filter(row =>
    [row.name, row.type, row.address, row.detail].some(value => value?.toLowerCase().includes(needle))
  )
}
