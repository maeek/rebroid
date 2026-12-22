import { deviceFieldMaxLength } from '@rebroid/core/virtual-machines/limits'
import { diskLimitFields, diskLimitGroups } from '@/shared/model/virtual-machines/disk-limits'
import { definitionErrorKey } from '@/shared/model/virtual-machines/machine-definition-errors'
import { kindOf, templates, usesFields, type DeviceChoice } from './device-catalog'
import type {
  VirtualMachineDefinition,
  VirtualMachineDefinitionChange,
  VirtualMachineDefinitionDevice,
  VirtualMachineDefinitionOperation
} from '@/shared/contracts/virtual-machines'

export type DeviceKind = VirtualMachineDefinitionDevice['kind']
export type FieldValue = string | number | boolean | null
export type DeviceFields = Record<string, FieldValue>
export type Resources = VirtualMachineDefinition['resources']

/** The id of the row that edits CPU and memory. It is never a device id. */
export const resourcesRowId = 'resources'

/** A device the draft adds. Its id is the draft name the server's errors refer to. */
export type AddedDevice = { id: string; kind: DeviceKind; fields: DeviceFields; template?: string }

/**
 * Everything the user changed and has not applied: field edits by device id, whole-device XML replacements, removed
 * ids, added devices and resources. A device is either edited through its fields or through its XML, never both.
 */
export type Draft = {
  tuning?: Record<string, string>
  resources: Partial<Resources>
  edits: Record<string, DeviceFields>
  xml: Record<string, string>
  removed: string[]
  added: AddedDevice[]
  /** The index the next added device gets. */
  nextAdded: number
}

export const emptyDraft = (): Draft => ({ resources: {}, edits: {}, xml: {}, removed: [], added: [], nextAdded: 0 })

const maxDeviceXmlBytes = 16384
/** A little below what the orchestrator reads as one request, in bytes; the rest is for what is sent around it. */
const maxChangeBytes = 1024 * 1024 - 1024
export const resourceLimits = { vcpus: { min: 1, max: 512 }, memoryMiB: { min: 16, max: 4194304 } } as const
const maxOperations = 64

/** What the server starts an added device from, so the draft row shows the same values. */
const deviceDefaults = (kind: DeviceKind): DeviceFields => {
  if (!usesFields(kind)) return {}
  if (kind === 'disk') {
    return {
      device: 'disk',
      target: '',
      bus: 'virtio',
      format: 'qcow2',
      sourceType: 'file',
      file: '',
      pool: null,
      volume: null,
      readOnly: false,
      ...Object.fromEntries(diskLimitFields.map(field => [field, null]))
    }
  }
  if (kind === 'interface') {
    return { mac: '', sourceType: 'network', network: 'default', bridge: null, model: 'virtio' }
  }
  return { type: 'vnc', listen: 'address', address: '127.0.0.1', port: null }
}

export const addDevice = (draft: Draft, choice: DeviceChoice): { draft: Draft; id: string } => {
  const kind = kindOf(choice)
  const template = choice === 'pci' || choice === 'mdev' ? templates[choice] : undefined
  const id = `new:${draft.nextAdded}`
  return {
    id,
    draft: {
      ...draft,
      added: [
        ...draft.added,
        {
          id,
          kind,
          fields: deviceDefaults(kind),
          template: template ?? (usesFields(kind) ? undefined : templates[kind])
        }
      ],
      nextAdded: draft.nextAdded + 1
    }
  }
}

const isAddedId = (id: string) => id.startsWith('new:')

const withoutKey = <Value>(record: Record<string, Value>, key: string) => {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key))
}

/** The fields a device shows: its saved fields with the draft's edits over them. */
export const effectiveFields = (device: VirtualMachineDefinitionDevice | AddedDevice, draft: Draft): DeviceFields =>
  'summary' in device ? { ...device.fields, ...draft.edits[device.id] } : device.fields

/** Sets one field. An edit equal to the saved value is dropped, and a device edited as XML goes back to fields. */
export const setField = (
  draft: Draft,
  device: VirtualMachineDefinitionDevice | AddedDevice,
  key: string,
  value: FieldValue
): Draft => {
  if (!('summary' in device)) {
    const changes: DeviceFields = { [key]: value }
    if (device.kind === 'disk' && key === 'device' && value === 'cdrom') {
      Object.assign(changes, { readOnly: true, format: 'raw', bus: 'sata' })
    }
    if (device.kind === 'disk' && key === 'pool' && value !== device.fields.pool) changes.volume = null
    return {
      ...draft,
      xml: withoutKey(draft.xml, device.id),
      added: draft.added.map(added =>
        added.id === device.id ? { ...added, fields: { ...added.fields, ...changes } } : added
      )
    }
  }
  const edited = { ...draft.edits[device.id], [key]: value }
  if (Object.is(device.fields[key], value)) delete edited[key]
  if (device.kind === 'disk' && key === 'pool' && value !== effectiveFields(device, draft).pool) {
    edited.volume = null
  }
  const edits =
    Object.keys(edited).length === 0 ? withoutKey(draft.edits, device.id) : { ...draft.edits, [device.id]: edited }
  return { ...draft, edits, xml: withoutKey(draft.xml, device.id) }
}

/** Replaces a device's XML. A fragment equal to the saved one is dropped; a changed one replaces the field edits. */
export const setDeviceXml = (
  draft: Draft,
  device: VirtualMachineDefinitionDevice | AddedDevice,
  xml: string
): Draft => {
  if (xml === ('summary' in device ? device.xml : device.template))
    return { ...draft, xml: withoutKey(draft.xml, device.id) }
  return { ...draft, xml: { ...draft.xml, [device.id]: xml }, edits: withoutKey(draft.edits, device.id) }
}

/** Drops a device's pending edits. */
export const revertDevice = (draft: Draft, id: string): Draft => ({
  ...draft,
  edits: withoutKey(draft.edits, id),
  xml: withoutKey(draft.xml, id)
})

/** Removes a saved device (its edits go with it) or drops an added one. */
export const removeDevice = (draft: Draft, id: string): Draft => {
  const next = revertDevice(draft, id)
  if (next.tuning?.bootOrder !== undefined) {
    const order = next.tuning.bootOrder
      .split(',')
      .filter(bootId => bootId !== id)
      .join(',')
    next.tuning = order ? { ...next.tuning, bootOrder: order } : withoutKey(next.tuning, 'bootOrder')
  }
  if (isAddedId(id)) return { ...next, added: draft.added.filter(added => added.id !== id) }
  return { ...next, removed: draft.removed.includes(id) ? draft.removed : [...draft.removed, id] }
}

export const restoreDevice = (draft: Draft, id: string): Draft => ({
  ...draft,
  removed: draft.removed.filter(removed => removed !== id)
})

export const setResource = (draft: Draft, saved: Resources, key: keyof Resources, value: number): Draft => {
  const resources = { ...draft.resources, [key]: value }
  if (saved[key] === value) delete resources[key]
  return { ...draft, resources }
}

export const effectiveResources = (saved: Resources, draft: Draft): Resources => ({ ...saved, ...draft.resources })

/** Whether a device of the draft differs from the saved one. */
export const isDeviceModified = (draft: Draft, id: string) =>
  id in draft.edits || id in draft.xml || draft.added.some(added => added.id === id)

export const isXmlManaged = (draft: Draft, id: string) => id in draft.xml

/** One change per resource row, edited device, removed device and added device. */
export const countChanges = (draft: Draft) =>
  (Object.keys(draft.resources).length > 0 || Object.keys(draft.tuning ?? {}).length ? 1 : 0) +
  new Set([...Object.keys(draft.edits), ...Object.keys(draft.xml).filter(id => !isAddedId(id))]).size +
  draft.removed.length +
  draft.added.length

/** Why a part of the draft is not valid yet, by the key the server reports the same refusal under. */
export type DraftErrors = Record<string, string[]>

const addError = (errors: DraftErrors, deviceId: string | null, field: string | null, code: string) => {
  const key = definitionErrorKey(deviceId, field)
  const codes = (errors[key] ??= [])
  if (!codes.includes(code)) codes.push(code)
}

const diskTarget = /^(vd|sd|hd|xvd)[a-z]+$/
const macAddress = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i
const isBlank = (value: FieldValue | undefined) => value === null || value === undefined || value === ''
const text = (value: FieldValue | undefined) => (typeof value === 'string' ? value.trim() : '')

const validateDisk = (errors: DraftErrors, id: string, fields: DeviceFields, added: boolean) => {
  const target = text(fields.target)
  if (added) {
    if (target === '') addError(errors, id, 'target', 'required')
    else if (!diskTarget.test(target)) addError(errors, id, 'target', 'invalid')
  }
  if (fields.sourceType === 'file') {
    const file = text(fields.file)
    if (file === '') addError(errors, id, 'file', 'required')
    else if (!file.startsWith('/')) addError(errors, id, 'file', 'invalid')
  }
  if (fields.sourceType === 'volume') {
    if (text(fields.pool) === '') addError(errors, id, 'pool', 'required')
    if (text(fields.volume) === '') addError(errors, id, 'volume', 'required')
  }
  for (const field of diskLimitFields) {
    const value = fields[field]
    if (isBlank(value)) continue
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) addError(errors, id, field, 'invalid')
  }
  for (const [total, ...directions] of diskLimitGroups) {
    if (!isBlank(fields[total]) && directions.some(field => !isBlank(fields[field]))) {
      addError(errors, id, total, 'limit_conflict')
    }
  }
}

const validateInterface = (errors: DraftErrors, id: string, fields: DeviceFields) => {
  const mac = text(fields.mac)
  if (mac !== '' && !macAddress.test(mac)) addError(errors, id, 'mac', 'invalid')
  if (fields.sourceType === 'network' && text(fields.network) === '') addError(errors, id, 'network', 'required')
  if (fields.sourceType === 'bridge' && text(fields.bridge) === '') addError(errors, id, 'bridge', 'required')
}

const validateGraphics = (errors: DraftErrors, id: string, fields: DeviceFields) => {
  const port = fields.port
  if (
    port !== null &&
    port !== undefined &&
    (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535)
  ) {
    addError(errors, id, 'port', 'invalid')
  }
}

/**
 * Checks the draft before it is sent: ranges, required and malformed fields, duplicate disk targets and MACs, XML
 * size and well-formedness. The server checks the whole change again on apply.
 */
export const validateDraft = (
  definition: VirtualMachineDefinition,
  draft: Draft,
  options: { xmlWellFormed?: (xml: string) => boolean } = {}
): DraftErrors => {
  const errors: DraftErrors = {}
  const resources = effectiveResources(definition.resources, draft)
  if (Object.keys(draft.resources).length > 0) {
    for (const key of ['vcpus', 'memoryMiB'] as const) {
      const value = resources[key]
      const { min, max } = resourceLimits[key]
      if (value === null || !Number.isInteger(value) || value < min || value > max) {
        addError(errors, null, key, 'invalid')
      }
    }
  }

  const kept = definition.devices.filter(device => !draft.removed.includes(device.id))
  const devices = [
    ...kept.map(device => ({ id: device.id, kind: device.kind, fields: effectiveFields(device, draft), added: false })),
    ...draft.added.map(added => ({ id: added.id, kind: added.kind, fields: added.fields, added: true }))
  ]
  const seen = new Map<string, string>()
  for (const { id, kind, fields, added } of devices) {
    const xml = draft.xml[id] ?? draft.added.find(device => device.id === id)?.template
    if (xml !== undefined) {
      if (xml.trim() === '' || (/=["']{2}/.test(xml) && !usesFields(kind) && added))
        addError(errors, id, null, 'required')
      else if (new TextEncoder().encode(xml).length > maxDeviceXmlBytes) addError(errors, id, null, 'limit')
      else if (options.xmlWellFormed && !options.xmlWellFormed(xml)) addError(errors, id, null, 'xml_invalid')
      continue
    }
    for (const [field, value] of Object.entries(fields)) {
      if (typeof value === 'string' && value.length > deviceFieldMaxLength) addError(errors, id, field, 'too_long')
    }
    if (kind === 'disk') validateDisk(errors, id, fields, added)
    if (kind === 'interface') validateInterface(errors, id, fields)
    if (kind === 'graphics') validateGraphics(errors, id, fields)
    const field = kind === 'disk' ? 'target' : 'mac'
    const unique = kind === 'graphics' ? '' : text(fields[field]).toLowerCase()
    if (unique !== '') {
      const identity = `${kind}:${unique}`
      if (seen.has(identity)) addError(errors, id, field, 'duplicate')
      else seen.set(identity, id)
    }
  }
  if (countOperations(draft) > maxOperations) addError(errors, null, null, 'limit')
  return errors
}

const countOperations = (draft: Draft) =>
  new Set([...Object.keys(draft.edits), ...Object.keys(draft.xml).filter(id => !isAddedId(id))]).size +
  draft.removed.length +
  draft.added.length

/** Whether the change is more than one request can carry. Only the XML of the whole domain gets that large. */
export const isChangeTooLarge = (change: VirtualMachineDefinitionChange) =>
  change.domainXml !== undefined && new TextEncoder().encode(JSON.stringify(change)).length > maxChangeBytes

/** The fields an added device sends: those the user filled in. The server fills the rest from its defaults. */
const filledFields = (fields: DeviceFields): DeviceFields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => !isBlank(value)))

/** The one request the draft makes, based on the definition's revision. Nothing in it means no change. */
export const buildChange = (definition: VirtualMachineDefinition, draft: Draft): VirtualMachineDefinitionChange => {
  const operations: VirtualMachineDefinitionOperation[] = []
  for (const id of draft.removed) operations.push({ op: 'remove', id })
  const edited = new Set([...Object.keys(draft.edits), ...Object.keys(draft.xml)])
  for (const device of definition.devices) {
    if (!edited.has(device.id) || draft.removed.includes(device.id)) continue
    const xml = draft.xml[device.id]
    operations.push(
      xml === undefined
        ? { op: 'update', id: device.id, fields: draft.edits[device.id] }
        : { op: 'update', id: device.id, xml }
    )
  }
  for (const added of draft.added) {
    const xml = draft.xml[added.id] ?? added.template
    operations.push(
      xml === undefined
        ? { op: 'add', id: added.id, kind: added.kind, fields: filledFields(added.fields) }
        : { op: 'add', id: added.id, kind: added.kind, xml }
    )
  }
  const change: VirtualMachineDefinitionChange = { expectedRevision: definition.revision, devices: operations }
  const { vcpus, memoryMiB } = effectiveResources(definition.resources, draft)
  if (Object.keys(draft.resources).length > 0 && vcpus !== null && memoryMiB !== null) {
    change.resources = { vcpus, memoryMiB }
  }
  if (Object.keys(draft.tuning ?? {}).length) change.tuning = draft.tuning
  return change
}
