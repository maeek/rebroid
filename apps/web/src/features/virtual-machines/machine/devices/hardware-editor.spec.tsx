// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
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
