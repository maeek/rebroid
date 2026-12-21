import { describeDomainDevice } from '../domain-facts'
import { child, parseXml, type XmlElement } from '../domain-xml'
import { buildChange, type DeviceKind, type Draft, type FieldValue } from './definition-draft'
import { usesFields } from './device-catalog'
import { domainXmlOutline } from './domain-xml-outline'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

export type ReviewField = {
  path: string
  source: 'xml' | 'typed' | 'resource' | 'tuning'
  before: FieldValue | undefined
  after: FieldValue | undefined
}

export type ReviewGroup = {
  id: string
  kind: DeviceKind | 'cpu' | 'ram' | 'boot' | 'domain'
  name?: string
  status: 'add' | 'remove' | 'update'
  fields: ReviewField[]
}

type Values = Record<string, FieldValue>

const fieldChanges = (before: Values, after: Values, source: ReviewField['source']): ReviewField[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(path =>
    Object.is(before[path], after[path]) ? [] : [{ path, source, before: before[path], after: after[path] }]
  )

// Include empty elements (read-only, feature flags, etc.) as well as attributes and text.
const elementFields = (element: XmlElement, prefix = element.name): Values => {
  const fields: Values = {}
  const visit = (node: XmlElement, path: string) => {
    for (const [name, value] of Object.entries(node.attributes)) fields[`${path}.${name}`] = value
    if (node.text || (!node.children.length && !Object.keys(node.attributes).length)) {
      fields[path] = node.text && node.attributes.unit ? `${node.text} ${node.attributes.unit}` : node.text || true
    }
    const counts = new Map<string, number>()
    for (const nested of node.children) {
      const index = counts.get(nested.name) ?? 0
      counts.set(nested.name, index + 1)
      visit(nested, `${path}.${nested.name}${index ? `[${index + 1}]` : ''}`)
    }
  }
  visit(element, prefix)
  return fields
}

const xmlFields = (xml: string | undefined) => {
  const root = xml ? parseXml(xml) : null
  return root ? elementFields(root) : {}
}

export const draftReview = (definition: VirtualMachineDefinition, draft: Draft, names: Record<string, string>) => {
  const groups: ReviewGroup[] = []
  const resources = fieldChanges(definition.resources, { ...definition.resources, ...draft.resources }, 'resource')
  for (const field of resources) {
    const kind = field.path === 'vcpus' ? 'cpu' : 'ram'
    groups.push({ id: kind, kind, status: 'update', fields: [field] })
  }
  const tuning = fieldChanges(definition.tuning ?? {}, { ...definition.tuning, ...draft.tuning }, 'tuning')
  for (const field of tuning) {
    let kind: ReviewGroup['kind'] = 'cpu'
    if (['boot', 'bootOrder', 'menu'].includes(field.path)) kind = 'boot'
    if (field.path === 'pages') kind = 'ram'
    const group = groups.find(candidate => candidate.id === kind)
    if (group) group.fields.push(field)
    else groups.push({ id: kind, kind, status: 'update', fields: [field] })
  }
  for (const operation of buildChange(definition, draft).devices) {
    const saved = definition.devices.find(device => device.id === operation.id)
    const kind = operation.op === 'add' ? operation.kind : saved?.kind
    if (!kind || !operation.id) continue
    let fields: ReviewField[]
    if (operation.op !== 'remove' && operation.xml !== undefined) {
      fields = fieldChanges(xmlFields(saved?.xml), xmlFields(operation.xml), 'xml')
    } else if (operation.op === 'remove' && !usesFields(kind)) {
      const before = xmlFields(saved?.xml)
      const values = Object.keys(before).length
        ? before
        : Object.fromEntries(Object.entries(saved?.fields ?? {}).map(([key, value]) => [`${kind}.${key}`, value]))
      fields = fieldChanges(values, {}, 'xml')
    } else {
      const before =
        operation.op === 'remove'
          ? Object.fromEntries(
              Object.entries(saved?.fields ?? {}).filter(([, value]) => value !== null && value !== '')
            )
          : (saved?.fields ?? {})
      const after = operation.op === 'remove' ? {} : { ...before, ...operation.fields }
      fields = fieldChanges(before, after, 'typed')
    }
    groups.push({ id: operation.id, kind, name: names[operation.id], status: operation.op, fields })
  }
  return groups
}

type DomainEntry = { id: string; kind: ReviewGroup['kind']; name?: string; identity?: string; values: Values }

const cpuTags = new Set(['vcpu', 'vcpus', 'cpu', 'cputune'])
const memoryTags = new Set(['memory', 'currentMemory', 'maxMemory', 'memoryBacking', 'memtune'])

const deviceIdentity = (kind: DeviceKind, element: XmlElement, id: string) => {
  if (kind === 'disk' || kind === 'interface') return id
  const alias = child(element, 'alias')?.attributes.name
  if (alias) return `alias:${alias}`
  const address = child(element, 'address')
  if (address) return `address:${JSON.stringify(Object.entries(address.attributes).sort())}`
  if (kind === 'controller') return `${element.attributes.type}:${element.attributes.index}`
  if (kind === 'input' || kind === 'graphics') return element.attributes.type
  const target = child(element, 'target')
  return target?.attributes.name ?? target?.attributes.port
}

const domainEntries = (xml: string): DomainEntry[] | null => {
  const outline = domainXmlOutline(xml)
  const root = parseXml(xml)
  if (!outline || !root) return null
  const entries: DomainEntry[] = []
  for (const { id, kind, index, element } of outline.devices) {
    const details = describeDomainDevice(element, index)
    let name = details?.name
    if (kind === 'disk') name = child(element, 'target')?.attributes.dev
    if (kind === 'interface') name = child(element, 'mac')?.attributes.address
    entries.push({ id, kind, name, identity: deviceIdentity(kind, element, id), values: elementFields(element) })
  }
  const domain: DomainEntry = { id: 'domain', kind: 'domain', values: {} }
  for (const [name, value] of Object.entries(root.attributes)) domain.values[`domain.${name}`] = value
  entries.push(domain)
  const sections = new Map<string, DomainEntry>()
  const addSection = (element: XmlElement, path: string, kind: DomainEntry['kind'], id: string, name?: string) => {
    let entry = sections.get(id)
    if (!entry) {
      entry = { id, kind, name, values: {} }
      sections.set(id, entry)
    }
    Object.assign(entry.values, elementFields(element, path))
  }
  const counts = new Map<string, number>()
  for (const element of root.children) {
    if (element.name === 'devices') {
      const unknownCounts = new Map<string, number>()
      for (const nested of element.children) {
        if (outline.devices.some(device => device.element.start === nested.start)) continue
        const index = unknownCounts.get(nested.name) ?? 0
        unknownCounts.set(nested.name, index + 1)
        const path = `devices.${nested.name}${index ? `[${index + 1}]` : ''}`
        addSection(nested, path, 'domain', `domain:${path}`, nested.name)
      }
      continue
    }
    const index = counts.get(element.name) ?? 0
    counts.set(element.name, index + 1)
    const path = `${element.name}${index ? `[${index + 1}]` : ''}`
    if (cpuTags.has(element.name)) addSection(element, path, 'cpu', 'cpu')
    else if (memoryTags.has(element.name)) addSection(element, path, 'ram', 'ram')
    else if (element.name === 'os') addSection(element, path, 'boot', 'boot')
    else addSection(element, path, 'domain', `domain:${element.name}`, element.name)
  }
  return [...sections.values(), ...entries]
}

/** Compare the saved domain with a complete draft, including edits made outside the hardware forms. */
export const domainReview = (before: string, after: string): ReviewGroup[] => {
  const original = domainEntries(before)
  const modified = domainEntries(after)
  if (!original || !modified) return []
  // Match unchanged repeated devices before using their positional IDs, so adding or removing one does not shift the rest.
  const remaining = [...modified]
  const unmatched = original.filter(entry => {
    const index = remaining.findIndex(
      candidate =>
        candidate.kind === entry.kind &&
        (entry.kind !== 'domain' || candidate.id === entry.id) &&
        !fieldChanges(entry.values, candidate.values, 'xml').length
    )
    if (index < 0) return true
    remaining.splice(index, 1)
    return false
  })
  // Match uniquely identifiable devices before positional IDs, including when another device was removed.
  const pairs = new Map<DomainEntry, DomainEntry>()
  for (const entry of unmatched) {
    if (!entry.identity) continue
    const sameIdentity = (candidate: DomainEntry) =>
      candidate.kind === entry.kind && candidate.identity === entry.identity
    if (unmatched.filter(sameIdentity).length !== 1 || remaining.filter(sameIdentity).length !== 1) continue
    const index = remaining.findIndex(sameIdentity)
    pairs.set(entry, remaining.splice(index, 1)[0])
  }
  const groups: ReviewGroup[] = []
  for (const entry of unmatched) {
    const index = remaining.findIndex(candidate => candidate.id === entry.id)
    let next = pairs.get(entry)
    if (!next && index !== -1) next = remaining.splice(index, 1)[0]
    const fields = fieldChanges(entry.values, next?.values ?? {}, 'xml')
    if (fields.length)
      groups.push({
        id: `before:${entry.id}`,
        kind: entry.kind,
        name: next?.name ?? entry.name,
        status: next ? 'update' : 'remove',
        fields
      })
  }
  for (const entry of remaining) {
    const fields = fieldChanges({}, entry.values, 'xml')
    if (fields.length)
      groups.push({ id: `after:${entry.id}`, kind: entry.kind, name: entry.name, status: 'add', fields })
  }
  return groups
}

/** Normalize XML serialization and indentation for the comparison only. Keep mixed content intact. */
export const formatReviewXml = (xml: string) => {
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  if (document.getElementsByTagNameNS('*', 'parsererror').length) return xml
  const indent = (element: Element, depth: number) => {
    if (element.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space') === 'preserve') return
    const nodes = Array.from(element.childNodes)
    const structural = nodes.filter(node => node.nodeType === 1 || node.nodeType === 8 || node.nodeType === 7)
    if (
      !structural.length ||
      nodes.some(node => node.nodeType === 4 || (node.nodeType === 3 && node.textContent?.trim()))
    )
      return
    for (const node of nodes) if (node.nodeType === 3) element.removeChild(node)
    for (const node of structural) {
      element.insertBefore(document.createTextNode(`\n${'  '.repeat(depth + 1)}`), node)
      if (node.nodeType === 1) indent(node as Element, depth + 1)
    }
    element.appendChild(document.createTextNode(`\n${'  '.repeat(depth)}`))
  }
  indent(document.documentElement, 0)
  return new XMLSerializer().serializeToString(document)
}
