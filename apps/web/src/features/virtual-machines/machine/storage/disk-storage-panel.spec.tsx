// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { setVirtualMachineBlockJobSpeedAction } from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { DiskStoragePanel } from './disk-storage-panel'
import { typeNoNumber } from './type-no-number.test-support'

vi.mock('@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions', () => ({
  beginVirtualMachineBackupAction: vi.fn(),
  createVirtualMachineCheckpointAction: vi.fn(),
  endVirtualMachineBlockJobAction: vi.fn(),
  resizeVirtualMachineDiskAction: vi.fn(),
  setVirtualMachineBlockJobSpeedAction: vi.fn(),
  startVirtualMachineBlockJobAction: vi.fn()
}))
vi.mock('./use-machine-storage', () => ({
  machineStorageQueryKey: () => ['storage'],
  useMachineStorage: () => ({
    data: {
      disks: [
        {
          target: 'vda',
          device: 'disk',
          source: { kind: 'file', path: '/images/a.qcow2' },
          format: 'qcow2',
          readonly: false,
          capacityBytes: 1024,
          allocationBytes: 1024,
          physicalBytes: 1024,
          backingChain: [],
          chainRevision: 'r1',
          job: { kind: 'copy', current: 1, end: 2, bandwidthMiBs: 5, ready: false }
        }
      ]
    }
  })
}))

const setSpeed = (value: string) => {
  fireEvent.input(screen.getByRole('spinbutton', { name: 'Speed limit' }), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Set' }))
}

beforeEach(() => vi.clearAllMocks())

it('refuses a speed that is no number instead of lifting the limit', () => {
  render(
    <DiskStoragePanel
      machine={{ hostId: 'lab-1', uuid: 'u' }}
      target='vda'
      running
    />,
    { wrapper: QueryClientWrapper }
  )
  const field = screen.getByRole('spinbutton', { name: 'Speed limit' })
  typeNoNumber(field)
  fireEvent.click(screen.getByRole('button', { name: 'Set' }))
  expect(field).toHaveAccessibleDescription(/Enter a whole number from 0 to 1,000,000\./)
  expect(setVirtualMachineBlockJobSpeedAction).not.toHaveBeenCalled()
})

it('says which speeds a running job takes', async () => {
  vi.mocked(setVirtualMachineBlockJobSpeedAction).mockResolvedValue(actionOk(undefined))
  render(
    <DiskStoragePanel
      machine={{ hostId: 'lab-1', uuid: 'u' }}
      target='vda'
      running
    />,
    { wrapper: QueryClientWrapper }
  )
  setSpeed('2000000')
  expect(screen.getByRole('spinbutton', { name: 'Speed limit' })).toHaveAccessibleDescription(
    /Enter a whole number from 0 to 1,000,000\./
  )
  expect(setVirtualMachineBlockJobSpeedAction).not.toHaveBeenCalled()
  setSpeed('8')
  await waitFor(() => expect(setVirtualMachineBlockJobSpeedAction).toHaveBeenCalledWith('lab-1', 'u', 'vda', 8))
  expect(screen.queryByText(/Enter a whole number/)).not.toBeInTheDocument()
})
