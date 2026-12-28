// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { forceOffVirtualMachine } from '@/lib/http/force-off-virtual-machine'
import { deleteVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { actionOk, ActionResultError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { DeleteMachineDialog } from './delete-machine-dialog'
import type { VirtualMachineRemovalPlan } from '@/shared/contracts/virtual-machines'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/provisioning-actions', () => ({
  deleteVirtualMachineAction: vi.fn()
}))

const machine = {
  hostId: 'local',
  uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
  name: 'build-ubuntu',
  displayName: 'Build server',
  state: 'running'
} as const
const refused = (code: 'host_busy' | 'host_unavailable') =>
  new ActionResultError({
    message: 'Refused.',
    messageKey: `errors.orchestrator.${code}`,
    code: 'upstream_unavailable',
    requestId: 'request'
  })

const open = async () => {
  render(
    <DeleteMachineDialog
      machine={machine}
      open
      onOpenChange={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  return screen.findByRole('dialog')
}

beforeEach(() => vi.clearAllMocks())

it('offers to force the machine off when a change that hangs keeps its disks from being read', async () => {
  const plan: VirtualMachineRemovalPlan = { disks: [] }
  vi.mocked(getBff).mockRejectedValueOnce(refused('host_busy')).mockResolvedValue(plan)
  vi.mocked(forceOffVirtualMachine).mockResolvedValue(actionOk({} as never))
  const dialog = await open()

  fireEvent.click(await within(dialog).findByRole('button', { name: 'Force off' }))

  await waitFor(() => expect(within(dialog).getByText('The machine has no disks.')).toBeInTheDocument())
  expect(forceOffVirtualMachine).toHaveBeenCalledWith(machine.hostId, machine.uuid)
  expect(within(dialog).queryByRole('button', { name: 'Force off' })).toBeNull()
})

it('only offers to read the disks again after another failure', async () => {
  vi.mocked(getBff).mockRejectedValue(refused('host_unavailable'))
  const dialog = await open()
  expect(await within(dialog).findByRole('button', { name: 'Try again' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'Force off' })).toBeNull()
})

it('deletes nothing when Enter is pressed on a checkbox', async () => {
  const plan: VirtualMachineRemovalPlan = { disks: [] }
  vi.mocked(getBff).mockResolvedValue(plan)
  const dialog = await open()
  await within(dialog).findByText('The machine has no disks.')
  const forceOff = within(dialog).getByRole('checkbox')
  fireEvent.click(forceOff)
  await waitFor(() => expect(within(dialog).getByRole('button', { name: /^Delete/ })).toBeEnabled())

  fireEvent.keyDown(forceOff, { key: 'Enter' })
  // The checkbox presses the submit button in a microtask.
  await Promise.resolve()
  expect(deleteVirtualMachineAction).not.toHaveBeenCalled()
})
