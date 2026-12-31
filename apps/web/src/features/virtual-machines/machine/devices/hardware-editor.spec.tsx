// @vitest-environment jsdom
import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createDiskVolumeAction } from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AddDeviceDialog } from './add-device-dialog'
import { templates, kindOf, type DeviceChoice } from './device-catalog'
import { DeviceFieldsForm } from './device-fields'
import { newDeviceXml } from './new-device-xml'
import { XmlDeviceFields } from './xml-device-fields'

vi.mock('@/server/orchestrator/virtual-machines/actions/storage-pool-actions', () => ({
  createDiskVolumeAction: vi.fn()
}))
vi.mock('./use-device-sources', () => ({
  useDeviceSources: () => ({
    pool: ['default'],
    poolUuid: 'pool-id',
    volume: ['existing.qcow2'],
    volumes: [{ name: 'existing.qcow2', format: 'qcow2' }],
    network: []
  })
}))

const Settings = () => {
  const [xml, setXml] = useState<string>(templates.rng)
  return (
    <>
      <XmlDeviceFields
        xml={xml}
        disabled={false}
        onChange={setXml}
      />
      <output>{xml}</output>
    </>
  )
}
describe('hardware editor', () => {
  it('seeds new disk XML with the current source, bus and target', () => {
    const fragment = newDeviceXml('disk', {
      sourceType: 'file',
      device: 'disk',
      target: 'vdb',
      bus: 'virtio',
      file: '/a&b',
      format: 'raw'
    })
    expect(fragment).toContain('file="/a&amp;b"')
    expect(fragment).toContain('dev="vdb" bus="virtio"')
  })

  it('keeps a cleared path editable and escapes its new value', () => {
    render(<Settings />)
    fireEvent.change(screen.getByDisplayValue('/dev/urandom'), { target: { value: '' } })
    fireEvent.change(screen.getByDisplayValue(''), { target: { value: '/dev/a&b' } })
    expect(screen.getByRole('status')).toHaveTextContent('/dev/a&amp;b')
  })
  it('offers USB, PCI and mediated host devices to admins', async () => {
    const pick = vi.fn()
    render(
      <AddDeviceDialog
        open
        onOpenChange={vi.fn()}
        onPick={pick}
      />
    )
    expect(await screen.findByText('USB host device')).toBeVisible()
    expect(screen.getByText('Mediated host device')).toBeVisible()
    fireEvent.click(screen.getByText('PCI host device'))
    expect(pick).toHaveBeenCalledWith('pci')
  })
  it('maps every preset to exactly one matching root', () => {
    for (const [choice, xml] of Object.entries(templates)) {
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      expect(doc.documentElement.tagName).toBe(kindOf(choice as DeviceChoice))
    }
  })
})

describe('device settings layout', () => {
  it.each(Object.entries(templates))('groups %s XML fields in a settings section', (_kind, xml) => {
    render(
      <XmlDeviceFields
        xml={xml}
        disabled={false}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByRole('region', { name: 'General' })).toBeVisible()
  })
  it.each(['disk', 'interface', 'graphics'] as const)('groups %s controls by purpose', kind => {
    render(
      <DeviceFieldsForm
        kind={kind}
        fields={{}}
        added
        disabled={false}
        errors={{}}
        onChange={vi.fn()}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('region', { name: 'General' })).toBeVisible()
    expect(screen.getByRole('region', { name: kind === 'disk' ? 'Storage source' : 'Connection' })).toBeVisible()
  })
})

it.each([
  ['disk', { device: 'disk', bus: 'virtio', format: 'qcow2', sourceType: 'file', file: '/a' }, ['Bus']],
  ['interface', { model: 'virtio', sourceType: 'network', network: 'default' }, ['Model']],
  ['graphics', { type: 'vnc', listen: 'address', address: '127.0.0.1' }, ['Type']]
] as const)('lets an owner change only the %s settings that are theirs', (kind, fields, own) => {
  render(
    <DeviceFieldsForm
      kind={kind}
      fields={{ ...fields }}
      saved={{ ...fields }}
      added={false}
      disabled={false}
      errors={{}}
      onChange={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  const controls = ['radiogroup', 'combobox', 'textbox', 'spinbutton', 'switch'].flatMap(role =>
    screen.queryAllByRole(role)
  )
  const isEnabled = (control: HTMLElement) =>
    [control, ...within(control).queryAllByRole('radio')].every(
      element => !element.matches(':disabled, [aria-disabled="true"], [data-disabled]')
    )
  expect(controls.length).toBeGreaterThan(own.length)
  expect(controls.filter(isEnabled)).toEqual(own.map(name => screen.getByLabelText(name)))
  expect(screen.getByText('An administrator sets what this device connects to.')).toBeVisible()
})

it('creates a volume from disk settings and stages its attachment', async () => {
  const change = vi.fn()
  vi.mocked(createDiskVolumeAction).mockResolvedValueOnce(actionOk(undefined))
  render(
    <DeviceFieldsForm
      administers
      hostId='host'
      kind='disk'
      fields={{ device: 'disk', sourceType: 'volume', pool: 'default' }}
      added
      disabled={false}
      errors={{}}
      onChange={change}
    />,
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  fireEvent.change(screen.getByLabelText('Disk name'), { target: { value: 'new.qcow2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  await waitFor(() =>
    expect(createDiskVolumeAction).toHaveBeenCalledWith({
      hostId: 'host',
      poolUuid: 'pool-id',
      name: 'new.qcow2',
      sizeGiB: 20
    })
  )
  expect(change).toHaveBeenCalledWith('volume', 'new.qcow2')
  expect(change).toHaveBeenCalledWith('format', 'qcow2')
})

it('says why a new disk is refused before and after it is sent', async () => {
  vi.mocked(createDiskVolumeAction).mockResolvedValueOnce(
    actionError({ message: 'x', code: 'conflict', messageKey: 'errors.orchestrator.volume_exists' })
  )
  render(
    <DeviceFieldsForm
      administers
      hostId='host'
      kind='disk'
      fields={{ device: 'disk', sourceType: 'volume', pool: 'default' }}
      added
      disabled={false}
      errors={{}}
      onChange={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  const name = screen.getByLabelText('Disk name')
  const size = screen.getByLabelText('Disk size')
  const create = screen.getByRole('button', { name: 'Create disk' })
  expect(name).toBeValid()
  expect(create).toBeDisabled()

  fireEvent.change(name, { target: { value: 'data' } })
  expect(name).toBeInvalid()
  expect(name).toHaveAccessibleDescription(
    'Use letters without accents (a-z), digits, underscores, hyphens and single dots. Start with a letter or digit and end in .qcow2 or .raw, with up to 122 characters before the ending.'
  )
  expect(create).toBeDisabled()

  fireEvent.change(name, { target: { value: 'data.qcow2' } })
  fireEvent.change(size, { target: { value: '513' } })
  expect(name).toBeValid()
  expect(size).toHaveAccessibleDescription(/from 1 to 512/)
  expect(create).toBeDisabled()

  fireEvent.change(size, { target: { value: '512' } })
  fireEvent.click(create)
  expect((await screen.findByRole('alert')).textContent).toBe(
    'The storage already has a disk with this name. Choose another name.'
  )
})

it('drops the refusal of a new disk once it no longer describes the form', async () => {
  render(
    <DeviceFieldsForm
      administers
      hostId='host'
      kind='disk'
      fields={{ device: 'disk', sourceType: 'volume' }}
      added
      disabled={false}
      errors={{}}
      onChange={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  const refuse = async () => {
    vi.mocked(createDiskVolumeAction).mockResolvedValueOnce(
      actionError({ message: 'x', code: 'conflict', messageKey: 'errors.orchestrator.volume_exists' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
    expect(await screen.findByRole('alert')).toBeVisible()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  fireEvent.change(screen.getByLabelText('Disk name'), { target: { value: 'base.qcow2' } })
  await refuse()
  fireEvent.change(screen.getByLabelText('Disk name'), { target: { value: 'fresh.qcow2' } })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await refuse()
  fireEvent.change(screen.getByLabelText('Disk size'), { target: { value: '30' } })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await refuse()
  fireEvent.click(screen.getByRole('combobox', { name: 'Storage' }))
  fireEvent.click(await screen.findByRole('option', { name: 'default' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Create disk' }))
  expect(screen.getByLabelText('Disk name')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await refuse()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  expect(screen.getByLabelText('Disk name')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps the kind of failure and the reference when a new disk fails without a precise reason', async () => {
  vi.mocked(createDiskVolumeAction).mockResolvedValueOnce(
    actionError({ message: 'Could not create the disk.', code: 'internal', requestId: 'req-1' })
  )
  render(
    <DeviceFieldsForm
      administers
      hostId='host'
      kind='disk'
      fields={{ device: 'disk', sourceType: 'volume', pool: 'default' }}
      added
      disabled={false}
      errors={{}}
      onChange={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  fireEvent.change(screen.getByLabelText('Disk name'), { target: { value: 'new.qcow2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create disk' }))
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Something went wrong. Could not create the disk. Reference: req-1'
  )
})

it('offers input device choices and accepts a custom XML value', async () => {
  const change = vi.fn()
  render(
    <XmlDeviceFields
      xml='<input type="mouse" bus="ps2"/>'
      disabled={false}
      onChange={change}
    />
  )
  const type = screen.getByRole('combobox', { name: 'Type' })
  fireEvent.click(type)
  fireEvent.input(type, { target: { value: 'keyboard' }, inputType: 'insertText' })
  fireEvent.click(await screen.findByRole('option', { name: 'Keyboard' }))
  expect(change).toHaveBeenLastCalledWith('<input type="keyboard" bus="ps2"/>')
  fireEvent.click(type)
  fireEvent.input(type, { target: { value: 'custom-input' }, inputType: 'insertText' })
  fireEvent.click(await screen.findByRole('option', { name: /custom-input/ }))
  expect(change).toHaveBeenLastCalledWith('<input type="custom-input" bus="ps2"/>')
})
it('shows named video memory and address fields with their units', () => {
  render(
    <XmlDeviceFields
      xml='<video><model type="qxl" ram="65536" heads="1"/><address type="pci" slot="0x01"/></video>'
      disabled={false}
      onChange={vi.fn()}
    />
  )
  expect(screen.getByRole('combobox', { name: 'Video model' })).toHaveValue('QXL')
  expect(screen.getByRole('combobox', { name: 'Primary BAR memory' })).toHaveValue('65536')
  const address = screen.getByRole('region', { name: 'Device address' })
  expect(within(address).getByDisplayValue('0x01')).not.toBeVisible()
  expect(within(address).getByText('PCI 0000:00:01.0')).toBeVisible()
  fireEvent.click(within(address).getByText('Device address'))
  expect(within(address).getByRole('textbox', { name: 'Slot' })).toBeVisible()
})

it('prioritizes actual host values, retains the saved value and accepts custom choices', async () => {
  const change = vi.fn()
  render(
    <XmlDeviceFields
      xml='<video><model type="qxl"/></video>'
      supportedOptions={{ 'video.model.type': ['virtio', 'vga'] }}
      disabled={false}
      onChange={change}
    />
  )
  const model = screen.getByRole('combobox', { name: 'Video model' })
  fireEvent.click(model)
  expect(await screen.findByRole('option', { name: 'VirtIO' })).toBeVisible()
  expect(screen.getByRole('option', { name: 'QXL' })).toBeVisible()
  expect(screen.queryByRole('option', { name: 'bochs' })).toBeNull()
  fireEvent.input(model, { target: { value: 'custom-gpu' }, inputType: 'insertText' })
  fireEvent.click(await screen.findByRole('option', { name: /custom-gpu/ }))
  expect(change).toHaveBeenLastCalledWith('<video><model type="custom-gpu"/></video>')
})

it('uses segmented choices for short lists and exposes a custom value input', () => {
  const change = vi.fn()
  const { rerender } = render(
    <XmlDeviceFields
      xml='<input type="mouse" bus="ps2"/>'
      disabled={false}
      onChange={change}
    />
  )
  const bus = screen.getByRole('radiogroup', { name: 'Bus' })
  expect(within(bus).getByRole('radio', { name: 'PS/2' })).toBeChecked()
  fireEvent.click(within(bus).getByRole('radio', { name: 'Other' }))
  expect(change).not.toHaveBeenCalled()
  fireEvent.change(screen.getByRole('textbox', { name: 'Custom value for Bus' }), { target: { value: 'custom-bus' } })
  expect(change).toHaveBeenLastCalledWith('<input type="mouse" bus="custom-bus"/>')
  rerender(
    <XmlDeviceFields
      xml='<input type="mouse" bus="custom-bus"/>'
      disabled={false}
      onChange={change}
    />
  )
  fireEvent.click(within(bus).getByRole('radio', { name: 'USB' }))
  expect(change).toHaveBeenLastCalledWith('<input type="mouse" bus="usb"/>')
})

it('displays Yes and No while retaining lowercase XML boolean values', () => {
  const change = vi.fn()
  render(
    <XmlDeviceFields
      xml='<video><model primary="yes"/></video>'
      disabled={false}
      onChange={change}
    />
  )
  const primary = screen.getByRole('radiogroup', { name: 'Primary adapter' })
  expect(within(primary).getByRole('radio', { name: 'Yes' })).toBeChecked()
  fireEvent.click(within(primary).getByRole('radio', { name: 'No' }))
  expect(change).toHaveBeenLastCalledWith('<video><model primary="no"/></video>')
})
