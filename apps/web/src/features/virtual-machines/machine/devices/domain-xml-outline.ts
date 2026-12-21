import { deviceKinds } from '@/shared/model/virtual-machines/device-kinds'
import { child, parseXml, type XmlElement } from '../domain-xml'
import { xmlWellFormed } from './xml-well-formed'
import type { DeviceKind } from './definition-draft'

type XmlOutlineRange = { start: number; end: number }
type XmlOutlineDevice = { id: string; kind: DeviceKind; index: number; element: XmlElement }

const isDeviceKind = (name: string): name is DeviceKind => (deviceKinds as readonly string[]).includes(name)

/** Read the current domain draft, using the same device IDs as the definition endpoint. */
export const domainXmlOutline = (xml: string) => {
  if (!xmlWellFormed(xml)) return null
  const root = parseXml(xml)
  if (root?.name !== 'domain') return null
  const ranges = new Map<string, XmlOutlineRange[]>()
  for (const [section, tags] of [
    ['cpu', ['vcpu', 'vcpus', 'cpu', 'cputune']],
    ['ram', ['memory', 'currentMemory', 'maxMemory', 'memoryBacking', 'memtune']],
    ['boot', ['os']]
  ] as const) {
    ranges.set(
      `resource:${section}`,
      tags.flatMap(tag => {
        const element = child(root, tag)
        return element ? [{ start: element.start, end: element.end }] : []
      })
    )
  }
  const devices: XmlOutlineDevice[] = []
  const counts = new Map<DeviceKind, number>()
  for (const element of child(root, 'devices')?.children ?? []) {
    const kind = element.name
    if (!isDeviceKind(kind)) continue
    const index = counts.get(kind) ?? 0
    counts.set(kind, index + 1)
    let identity: string | undefined
    if (kind === 'disk') identity = child(element, 'target')?.attributes.dev
    if (kind === 'interface') identity = child(element, 'mac')?.attributes.address?.toLowerCase()
    let id = `${kind}:${identity || index}`
    while (ranges.has(id)) id += '#'
    ranges.set(id, [{ start: element.start, end: element.end }])
    devices.push({ id, kind, index, element })
    const boot = child(element, 'boot')
    if (boot) ranges.get('resource:boot')?.push({ start: boot.start, end: boot.end })
  }
  return { ranges, devices }
}

/** Device ranges take precedence over a resource range nested inside a device. */
export const domainXmlSectionAt = (outline: ReturnType<typeof domainXmlOutline>, offset: number) => {
  if (!outline) return null
  const contains = ({ start, end }: XmlOutlineRange) => start <= offset && offset < end
  const device = outline.devices.find(({ element }) => contains(element))
  if (device) return device.id
  for (const [id, ranges] of outline.ranges) {
    if (ranges.some(contains)) return id
  }
  return null
}
