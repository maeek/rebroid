// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { emptyDraft, removeDevice, setDeviceXml, setField, setResource } from './definition-draft'
import { domainReview, draftReview, formatReviewXml } from './definition-review-model'
import type { VirtualMachineDefinition } from '@/shared/contracts/virtual-machines'

const definition: VirtualMachineDefinition = {
  revision: 'r1',
  persistent: true,
  running: false,
  resources: { vcpus: 4, memoryMiB: 4096 },
  devices: [
    {
      kind: 'input',
      id: 'input:0',
      summary: 'tablet',
      fields: {},
      xml: '<input type="tablet" bus="usb"><address type="usb" port="4"/></input>'
    },
    {
      kind: 'interface',
      id: 'interface:52:54:00:ab:cd:ef',
      summary: 'network',
      fields: { model: 'e1000e', network: 'default' },
      xml: '<interface><model type="e1000e"/></interface>'
    },
    {
      kind: 'controller',
      id: 'controller:0',
      summary: 'controller',
      fields: { type: 'pci', model: 'pcie-root-port' },
      xml: '<controller type="pci" model="pcie-root-port"/>'
    }
  ]
}

describe('review changes', () => {
  it('shows only changed fields of XML and typed devices alongside resource changes', () => {
    const [input, network] = definition.devices
    let draft = setDeviceXml(emptyDraft(), input, input.xml.replace('bus="usb"', 'bus="virtio"'))
    draft = setField(draft, network, 'model', 'virtio')
    draft = setResource(draft, definition.resources, 'vcpus', 6)
    expect(draftReview(definition, draft, {})).toMatchObject([
      { kind: 'cpu', fields: [{ path: 'vcpus', before: 4, after: 6 }] },
      { kind: 'input', fields: [{ path: 'input.bus', before: 'usb', after: 'virtio' }] },
      { kind: 'interface', fields: [{ path: 'model', before: 'e1000e', after: 'virtio' }] }
    ])
  })

  it('shows the configuration of a removed XML device', () => {
    const [group] = draftReview(definition, removeDevice(emptyDraft(), 'input:0'), {})
    expect(group.status).toBe('remove')
    expect(group.fields).toContainEqual({ path: 'input.bus', source: 'xml', before: 'usb', after: undefined })
    const [controller] = draftReview(definition, removeDevice(emptyDraft(), 'controller:0'), {})
    expect(controller.fields).toContainEqual({
      path: 'controller.type',
      source: 'xml',
      before: 'pci',
      after: undefined
    })
    expect(controller.fields).toContainEqual({
      path: 'controller.model',
      source: 'xml',
      before: 'pcie-root-port',
      after: undefined
    })
  })

  it('compares full XML, including resource changes and repeated device removal', () => {
    const before =
      '<domain><vcpu>4</vcpu><devices><input type="mouse" bus="usb"/><input type="keyboard" bus="usb"/><video><model type="qxl"/></video></devices></domain>'
    const after = before
      .replace('<vcpu>4</vcpu>', '<vcpu>8</vcpu>')
      .replace('<input type="mouse" bus="usb"/>', '')
      .replace('type="qxl"', 'type="virtio"')
    expect(domainReview(before, after)).toMatchObject([
      { kind: 'cpu', status: 'update', fields: [{ path: 'vcpu', before: '4', after: '8' }] },
      { kind: 'input', status: 'remove' },
      { kind: 'video', status: 'update', fields: [{ path: 'video.model.type', before: 'qxl', after: 'virtio' }] }
    ])
  })

  it('normalizes indentation and quote style for a clean comparison', () => {
    const original = "<domain><devices><input type='mouse'/></devices></domain>"
    const changed = '<domain>\n  <devices>\n    <input type="mouse"/>\n  </devices>\n</domain>'
    expect(formatReviewXml(original)).toBe(formatReviewXml(changed))
    expect(formatReviewXml('<domain><metadata><tag>foo <b>bar</b> baz</tag></metadata></domain>')).toContain(
      '<tag>foo <b>bar</b> baz</tag>'
    )
  })

  it('distinguishes removing one input device from changing a remaining input device', () => {
    const before =
      '<domain><devices><input type="mouse" bus="usb"/><input type="keyboard" bus="usb"/></devices></domain>'
    const after = '<domain><devices><input type="keyboard" bus="virtio"/></devices></domain>'
    expect(domainReview(before, after)).toMatchObject([
      { kind: 'input', name: 'Mouse', status: 'remove' },
      {
        kind: 'input',
        name: 'Keyboard',
        status: 'update',
        fields: [{ path: 'input.bus', before: 'usb', after: 'virtio' }]
      }
    ])
  })
})
