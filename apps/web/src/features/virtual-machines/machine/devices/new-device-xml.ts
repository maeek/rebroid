import type { DeviceFields } from './definition-draft'
import type { FieldKind } from './device-catalog'

/** Seed the advanced tab from the current settings of an unsaved device. */
export const newDeviceXml = (kind: FieldKind, fields: DeviceFields) => {
  const doc = document.implementation.createDocument(null, kind)
  const root = doc.documentElement
  const child = (tag: string, attributes: DeviceFields = {}) => {
    const element = doc.createElement(tag)
    for (const [key, value] of Object.entries(attributes)) {
      if (value !== null) element.setAttribute(key, String(value))
    }
    root.appendChild(element)
  }
  if (kind === 'disk') {
    const volume = fields.sourceType === 'volume'
    root.setAttribute('type', volume ? 'volume' : 'file')
    root.setAttribute('device', String(fields.device))
    child('driver', { name: 'qemu', type: fields.format ?? null })
    if (volume) child('source', { pool: fields.pool ?? '', volume: fields.volume ?? '' })
    if (fields.sourceType === 'file') child('source', { file: fields.file ?? '' })
    child('target', { dev: fields.target ?? '', bus: fields.bus ?? null })
    if (fields.readOnly) child('readonly')
  } else if (kind === 'interface') {
    const source = fields.sourceType === 'bridge' ? 'bridge' : 'network'
    root.setAttribute('type', source)
    if (fields.mac) child('mac', { address: fields.mac })
    child('source', { [source]: fields[source] ?? '' })
    if (fields.model) child('model', { type: fields.model })
  } else {
    root.setAttribute('type', String(fields.type))
    if (fields.listen === 'address') {
      root.setAttribute('port', String(fields.port ?? -1))
      root.setAttribute('autoport', fields.port == null ? 'yes' : 'no')
    }
    child('listen', {
      type: fields.listen ?? null,
      address: fields.listen === 'address' ? (fields.address ?? null) : null
    })
  }
  return new XMLSerializer().serializeToString(root)
}
