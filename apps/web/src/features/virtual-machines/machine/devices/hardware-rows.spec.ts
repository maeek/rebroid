import { describe, expect, it } from 'vitest'
import { noHardwareLinks } from '../../admin/hardware-links'
import { emptyDraft, removeDevice, setField } from './definition-draft'
import { editorDevices, filterRows, readOnlyRows, type HardwareRow, type HardwareRowLabels } from './hardware-rows'
import type { DomainFacts } from '../domain-facts'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

const labels: HardwareRowLabels = {
  kind: kind => `kind:${kind}`,
  newDevice: 'New device',
  hardware: key => key
}

const definition = {
  revision: 'r1',
  running: false,
  persistent: true,
  resources: { vcpus: 2, memoryMiB: 2048 },
  devices: [
    {
      id: 'disk:vda',
      kind: 'disk',
      summary: 'vda',
      xml: "<disk type='file' device='disk'/>",
      fields: { target: 'vda', device: 'disk', sourceType: 'file', file: '/images/a.qcow2' }
    },
    {
      id: 'rng:0',
      kind: 'rng',
      summary: 'virtio',
      xml: "<rng model='virtio'><backend model='random'>/dev/urandom</backend></rng>",
      fields: {}
    }
  ]
} as unknown as VirtualMachineDefinition

const facts = {
  addresses: { disks: { vda: 'pci 0000:04:00.0' }, interfaces: {} },
  devices: [
    { id: 'controller:0', category: 'controllers', name: 'usb', type: 'qemu-xhci', address: null, detail: null }
  ]
} as unknown as DomainFacts

describe('editor devices', () => {
  it('describes stored devices from their fields or XML, with the address the domain gives them', () => {
    const [disk, rng] = editorDevices(definition, emptyDraft(), {}, { links: noHardwareLinks, facts, labels })
    expect(disk?.row).toMatchObject({
      id: 'disk:vda',
      category: 'storage',
      name: 'vda',
      mono: true,
      detail: '/images/a.qcow2',
      address: 'pci 0000:04:00.0',
      editable: true,
      modified: false
    })
    expect(disk?.reviewName).toBe('vda')
    expect(rng?.row.name).toBe('kind:rng')
    expect(rng?.reviewName).toBe(rng?.row.detail ?? rng?.row.name)
  })

  it('carries what the draft does to a device and where it has errors', () => {
    const device = definition.devices[0]!
    const draft = removeDevice(setField(emptyDraft(), device, 'file', '/images/b.qcow2'), 'rng:0')
    const [disk, rng] = editorDevices(
      definition,
      draft,
      { 'disk:vda/file': ['required'] },
      { links: noHardwareLinks, facts, labels }
    )
    expect(disk?.row).toMatchObject({ detail: '/images/b.qcow2', modified: true, invalid: true })
    expect(rng).toMatchObject({ removed: true, row: { removed: true } })
  })
})

describe('rows', () => {
  it('lists the devices the editor does not change as read-only rows', () => {
    expect(readOnlyRows(facts)).toEqual([
      {
        id: 'controller:0',
        category: 'controllers',
        name: 'usb',
        mono: true,
        type: 'qemu-xhci',
        address: null,
        detail: null
      }
    ])
    expect(readOnlyRows(null)).toEqual([])
  })

  it('filters by name, type, address or detail, ignoring case', () => {
    const rows: HardwareRow[] = [
      { id: 'a', category: 'storage', name: 'vda', type: 'Disk', address: 'pci 0000:04:00.0', detail: '/a.qcow2' },
      { id: 'b', category: 'network', name: '52:54:00:aa:bb:cc', type: 'virtio', address: null, detail: 'default' }
    ]
    expect(filterRows(rows, '  ').map(row => row.id)).toEqual(['a', 'b'])
    expect(filterRows(rows, 'QCOW').map(row => row.id)).toEqual(['a'])
    expect(filterRows(rows, 'default').map(row => row.id)).toEqual(['b'])
  })
})
