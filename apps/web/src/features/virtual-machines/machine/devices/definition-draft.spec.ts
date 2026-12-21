import { describe, expect, it } from 'vitest'
import {
  addDevice,
  buildChange,
  countChanges,
  effectiveFields,
  emptyDraft,
  removeDevice,
  restoreDevice,
  setDeviceXml,
  setField,
  setResource,
  validateDraft
} from './definition-draft'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

const disk = {
  id: 'disk:vda',
  kind: 'disk' as const,
  summary: 'vda',
  fields: {
    device: 'disk',
    target: 'vda',
    bus: 'virtio',
    format: 'qcow2',
    sourceType: 'file',
    file: '/a.qcow2',
    pool: null,
    volume: null,
    readOnly: false
  },
  xml: '<disk/>'
}
const nic = {
  id: 'interface:52:54:00:00:00:01',
  kind: 'interface' as const,
  summary: 'nic',
  fields: { mac: '52:54:00:00:00:01', sourceType: 'network', network: 'default', bridge: null, model: 'virtio' },
  xml: '<interface/>'
}
const definition: VirtualMachineDefinition = {
  revision: 'a'.repeat(64),
  resources: { vcpus: 2, memoryMiB: 2048 },
  persistent: true,
  running: false,
  devices: [disk, nic]
}

describe('definition draft', () => {
  it('has no change until something is edited', () => {
    expect(countChanges(emptyDraft())).toBe(0)
    expect(buildChange(definition, emptyDraft())).toEqual({ expectedRevision: definition.revision, devices: [] })
  })

  it('records an edit by id and drops it when the value returns to the saved one', () => {
    const edited = setField(emptyDraft(), disk, 'bus', 'sata')
    expect(effectiveFields(disk, edited).bus).toBe('sata')
    expect(buildChange(definition, edited).devices).toEqual([{ op: 'update', id: disk.id, fields: { bus: 'sata' } }])
    expect(countChanges(setField(edited, disk, 'bus', 'virtio'))).toBe(0)
  })

  it('lets XML replace field edits and a field edit replace XML', () => {
    const edited = setField(emptyDraft(), disk, 'bus', 'sata')
    const withXml = setDeviceXml(edited, disk, '<disk type="file"/>')
    expect(withXml.edits).toEqual({})
    expect(buildChange(definition, withXml).devices).toEqual([
      { op: 'update', id: disk.id, xml: '<disk type="file"/>' }
    ])
    const back = setField(withXml, disk, 'bus', 'scsi')
    expect(back.xml).toEqual({})
    expect(countChanges(setDeviceXml(back, disk, disk.xml))).toBe(1)
    expect(countChanges(setDeviceXml(withXml, disk, disk.xml))).toBe(0)
  })

  it('removes a device with its edits and restores it', () => {
    const removed = removeDevice(setField(emptyDraft(), disk, 'bus', 'sata'), disk.id)
    expect(removed.edits).toEqual({})
    expect(buildChange(definition, removed).devices).toEqual([{ op: 'remove', id: disk.id }])
    expect(countChanges(restoreDevice(removed, disk.id))).toBe(0)
  })

  it('adds devices under new:N names and sends only filled fields', () => {
    const first = addDevice(emptyDraft(), 'disk')
    const second = addDevice(first.draft, 'graphics')
    expect([first.id, second.id]).toEqual(['new:0', 'new:1'])
    const filled = setField(
      setField(second.draft, second.draft.added[0]!, 'target', 'vdb'),
      second.draft.added[0]!,
      'file',
      '/b.qcow2'
    )
    const change = buildChange(definition, filled)
    expect(change.devices[0]).toMatchObject({
      op: 'add',
      id: 'new:0',
      kind: 'disk',
      fields: { target: 'vdb', file: '/b.qcow2' }
    })
    expect(change.devices[0]?.fields).not.toHaveProperty('pool')
    expect(removeDevice(filled, 'new:0').added.map(device => device.id)).toEqual(['new:1'])
  })

  it('sends both resources when one changes', () => {
    const draft = setResource(emptyDraft(), definition.resources, 'vcpus', 4)
    expect(buildChange(definition, draft).resources).toEqual({ vcpus: 4, memoryMiB: 2048 })
    expect(countChanges(setResource(draft, definition.resources, 'vcpus', 2))).toBe(0)
  })

  it('validates resources, required fields and duplicates', () => {
    const draft = setResource(emptyDraft(), definition.resources, 'vcpus', 0)
    expect(validateDraft(definition, draft)['/vcpus']).toEqual(['invalid'])

    const added = addDevice(emptyDraft(), 'disk')
    expect(validateDraft(definition, added.draft)).toMatchObject({
      'new:0/target': ['required'],
      'new:0/file': ['required']
    })

    const duplicate = setField(
      addDevice(emptyDraft(), 'disk').draft,
      { id: 'new:0', kind: 'disk', fields: {} },
      'target',
      'vda'
    )
    expect(validateDraft(definition, duplicate)['new:0/target']).toContain('duplicate')

    const bad = setField(emptyDraft(), nic, 'mac', 'nope')
    expect(validateDraft(definition, bad)[`${nic.id}/mac`]).toEqual(['invalid'])
  })

  it('takes either a total I/O limit or read and write limits', () => {
    const total = setField(emptyDraft(), disk, 'totalIopsSec', 500)
    expect(validateDraft(definition, total)).toEqual({})
    const both = setField(total, disk, 'readIopsSec', 200)
    expect(validateDraft(definition, both)[`${disk.id}/totalIopsSec`]).toEqual(['limit_conflict'])
    const zero = setField(emptyDraft(), disk, 'writeBytesSec', 0)
    expect(validateDraft(definition, zero)[`${disk.id}/writeBytesSec`]).toEqual(['invalid'])
  })

  it('validates XML size and well-formedness', () => {
    const empty = setDeviceXml(emptyDraft(), disk, ' ')
    expect(validateDraft(definition, empty)[`${disk.id}/`]).toEqual(['required'])
    const broken = setDeviceXml(emptyDraft(), disk, '<disk')
    expect(validateDraft(definition, broken, { xmlWellFormed: () => false })[`${disk.id}/`]).toEqual(['xml_invalid'])
    expect(validateDraft(definition, broken, { xmlWellFormed: () => true })).toEqual({})
    const huge = setDeviceXml(emptyDraft(), disk, `<disk>${'x'.repeat(16384)}</disk>`)
    expect(validateDraft(definition, huge)[`${disk.id}/`]).toEqual(['limit'])
  })

  it('accepts an untouched definition', () => {
    expect(validateDraft(definition, emptyDraft())).toEqual({})
  })
})

describe('additional hardware drafts', () => {
  it.each(['pci', 'mdev', 'hostdev'] as const)(
    'requires identifiers for %s and submits a single hostdev operation',
    choice => {
      const { draft, id } = addDevice(emptyDraft(), choice)
      expect(validateDraft(definition, draft)[id + '/']).toContain('required')
      const device = draft.added[0]!
      const xml = device.template!.replaceAll('=""', '="1"')
      const edited = setDeviceXml(draft, device, xml)
      expect(countChanges(edited)).toBe(1)
      expect(buildChange(definition, edited).devices).toEqual([{ op: 'add', id, kind: 'hostdev', xml }])
      expect(countChanges(removeDevice(edited, id))).toBe(0)
    }
  )
  it('keeps new XML devices in the same change as resource edits', () => {
    const { draft } = addDevice(setResource(emptyDraft(), definition.resources, 'vcpus', 4), 'vsock')
    expect(buildChange(definition, draft)).toMatchObject({
      resources: { vcpus: 4 },
      devices: [{ kind: 'vsock', xml: expect.stringContaining('<cid') }]
    })
  })
})
