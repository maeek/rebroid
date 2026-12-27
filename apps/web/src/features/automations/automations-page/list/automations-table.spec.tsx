import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { deleteAutomationsAction } from '@/server/orchestrator/automations/automation-management-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { previewWorkflow, previewWorkflowGridRow } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationsTable } from './automations-table'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const refresh = vi.fn()

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/automations/workflows',
  useRouter: () => ({ push: vi.fn(), refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-management-actions', () => ({
  deleteAutomationsAction: vi.fn()
}))

const rows = ['Backup', 'Cleanup'].map(name => ({ ...previewWorkflowGridRow, id: name.toLowerCase(), name }))
const both: WorkflowMachineType[] = ['android', 'virtual-machine']

const machines = [
  { kind: 'managed' as const, id: 'phone', name: 'Shop phone' },
  { kind: 'virtual-machine' as const, hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }
]

const renderTable = (machineTypes: WorkflowMachineType[], items = rows) =>
  render(
    <AutomationsTable
      machines={machines}
      automationsPage={{
        items,
        total: items.length,
        page: 1,
        pageSize: 20,
        facets: { tags: [], targetDeviceIds: [] }
      }}
      gridQuery={{}}
      machineTypes={machineTypes}
      renderPage={(toolbar, content) => (
        <>
          {toolbar}
          {content}
        </>
      )}
    />,
    { wrapper: QueryClientWrapper }
  )

const deleteBoth = async () => {
  renderTable(['android'])
  for (const name of [/Backup/, /Cleanup/]) {
    fireEvent.click(within(screen.getByRole('row', { name })).getByRole('checkbox'))
  }
  fireEvent.click(screen.getByRole('button', { name: /^Delete/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Delete 2 selected workflows?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete workflows' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

beforeEach(() => {
  vi.resetAllMocks()
})

it('deletes the selected workflows in one request and leaves the refresh to the server', async () => {
  vi.mocked(deleteAutomationsAction).mockResolvedValue(actionOk([actionOk(previewWorkflow), actionOk(previewWorkflow)]))
  await deleteBoth()
  expect(deleteAutomationsAction).toHaveBeenCalledExactlyOnceWith(['backup', 'cleanup'])
  expect(toast).toHaveBeenCalledExactlyOnceWith({ variant: 'success', title: 'Selected workflows deleted' })
  expect(refresh).not.toHaveBeenCalled()
})

it('keeps a workflow that was not deleted selected', async () => {
  vi.mocked(deleteAutomationsAction).mockResolvedValue(
    actionOk([actionOk(previewWorkflow), actionError({ message: 'In use.', code: 'conflict' })])
  )
  await deleteBoth()
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ variant: 'danger', title: 'Some workflows could not be deleted' })
  )
  expect(within(screen.getByRole('row', { name: /Backup/ })).getByRole('checkbox')).not.toBeChecked()
  expect(within(screen.getByRole('row', { name: /Cleanup/ })).getByRole('checkbox')).toBeChecked()
  // The deletion that worked refreshes the page itself.
  expect(refresh).not.toHaveBeenCalled()
})

it('rereads the page after a lost request, which may have deleted workflows', async () => {
  vi.mocked(deleteAutomationsAction).mockRejectedValue(new Error('Offline'))
  await deleteBoth()
  expect(within(screen.getByRole('row', { name: /Backup/ })).getByRole('checkbox')).toBeChecked()
  expect(refresh).toHaveBeenCalledOnce()
})

it('shows the type once there is more than one to tell apart', () => {
  const machineRow = {
    ...rows[1],
    machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }]
  }
  const types = (machineTypes: WorkflowMachineType[], items = rows) => {
    const { unmount } = renderTable(machineTypes, items)
    const headers = screen.getAllByRole('columnheader').map(header => header.textContent)
    const column = headers.indexOf('Type')
    const found =
      column < 0
        ? null
        : screen
            .getAllByRole('row')
            .slice(1)
            .map(row => within(row).getAllByRole('cell')[column].textContent)
    unmount()
    return found && { after: headers[column - 1], found }
  }
  expect(types(['android'])).toBeNull()
  expect(types(both)).toEqual({ after: expect.stringMatching(/^Workflow/) as unknown, found: ['Android', 'Android'] })
  expect(types(['android'], [rows[0], machineRow])?.found).toEqual(['Android', 'Virtual machine'])
  expect(types(['virtual-machine'], [machineRow])).toBeNull()
})

it('names and links the machine that a workflow is scheduled on, and counts the others', () => {
  const on = (id: string, targets: Partial<(typeof rows)[0]>) => ({ ...rows[0], id, name: id, ...targets })
  const none = { targetDeviceIds: [], targetVirtualMachines: [] }
  renderTable(both, [
    on('Phone', { ...none, targetDeviceIds: ['phone'] }),
    on('Server', { ...none, targetVirtualMachines: [{ hostId: 'lab', uuid: 'uuid' }] }),
    on('Gone', { ...none, targetVirtualMachines: [{ hostId: 'attic', uuid: 'uuid' }] }),
    on('Several', { targetDeviceIds: ['phone', 'uuid'], targetVirtualMachines: [{ hostId: 'lab', uuid: 'uuid' }] })
  ])
  const row = (name: string) => within(screen.getByRole('row', { name: new RegExp(name) }))
  expect(row('Phone').getByRole('link', { name: 'Shop phone' })).toHaveAttribute('href', '/machines/android/phone')
  expect(row('Server').getByRole('link', { name: 'Build server' })).toHaveAttribute('href', '/machines/vm/lab/uuid')
  // A machine with the same UUID on another host is only its id.
  expect(row('Gone').getByText('uuid')).toBeVisible()
  expect(row('Gone').queryByRole('link', { name: 'uuid' })).toBeNull()
  expect(row('Several').getByRole('link', { name: 'Shop phone' })).toBeVisible()
  expect(row('Several').getByRole('button', { name: /uuid, Build server/ })).toHaveTextContent('+2')
})
