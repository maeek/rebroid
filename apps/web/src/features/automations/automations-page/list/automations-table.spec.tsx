import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { deleteAutomationsAction } from '@/server/orchestrator/automations/automation-management-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { previewWorkflow, previewWorkflowGridRow } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationsTable } from './automations-table'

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

const deleteBoth = async () => {
  render(
    <AutomationsTable
      applications={[]}
      automationsPage={{
        items: ['Backup', 'Cleanup'].map(name => ({ ...previewWorkflowGridRow, id: name.toLowerCase(), name })),
        total: 2,
        page: 1,
        pageSize: 20,
        facets: { tags: [], targetDeviceIds: [] }
      }}
      gridQuery={{}}
      renderPage={(toolbar, content) => (
        <>
          {toolbar}
          {content}
        </>
      )}
    />,
    { wrapper: QueryClientWrapper }
  )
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
