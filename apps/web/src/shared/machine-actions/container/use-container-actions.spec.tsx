import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { withBusyMachines } from '@/shared/testing/busy-machines-wrapper'
import { useContainerActions } from './use-container-actions'
import type { BusyMachine } from '@/shared/contracts/busy-machine'
import type { ContainerActionTarget } from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

const run = vi.hoisted(() => vi.fn())
vi.mock('@/lib/http/bff', () => ({ getBff: () => new Promise(() => undefined) }))
vi.mock('./use-workspace-switch', () => ({
  useWorkspaceAnswer: () => vi.fn(),
  useWorkspaceSwitch: () => ({ run, pendingOf: () => undefined })
}))

const editor = {
  id: 'w1',
  name: 'Editor',
  state: 'running',
  keepsHome: true,
  cleanRun: false
} as unknown as ContainerActionTarget
const held: BusyMachine = {
  targetKind: 'container-workspace',
  targetDeviceId: 'w1',
  run: { driver: 'assistant', workflowName: null, href: null }
}

const Page = () => {
  const actions = useContainerActions()
  const primary = actions.primaryFor(editor, { operate: true } as ContainerWorkspaceAbilities)
  return (
    <>
      <button onClick={() => primary?.onSelect?.()}>Switch</button>
      {actions.dialogs}
    </>
  )
}

beforeEach(() => run.mockReset().mockResolvedValue(true))

it('stops a container that keeps its files at once', () => {
  render(<Page />, { wrapper: withBusyMachines([]) })
  fireEvent.click(screen.getByRole('button', { name: 'Switch' }))
  expect(run).toHaveBeenCalledWith(editor, 'stop')
})

it('asks first while a run uses it, and does not speak of lost files', async () => {
  render(<Page />, { wrapper: withBusyMachines([held]) })
  fireEvent.click(screen.getByRole('button', { name: 'Switch' }))
  const dialog = await screen.findByRole('dialog', { name: 'Stop Editor?' })
  expect(run).not.toHaveBeenCalled()
  expect(dialog).toHaveTextContent('Its saved files are kept.')
  expect(dialog).toHaveTextContent('An AI assistant is working here.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
  expect(run).toHaveBeenCalledWith(editor, 'stop')
})
