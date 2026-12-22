import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import {
  deleteApplicationsAction,
  stopApplicationsAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { galleryPreviewApplications } from '../apps-gallery-preview-data'
import { AppsListBulkDialog } from './apps-list-bulk-dialog'
import { AppsListProvider, type BulkAction } from './apps-list-context'
import { useAppsListController } from './use-apps-list-controller'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn() })
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/http/bff')>()),
  getBff: vi.fn(() => new Promise(() => {})),
  sendBff: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  startApplicationsAction: vi.fn(),
  stopApplicationsAction: vi.fn(),
  deleteApplicationsAction: vi.fn()
}))

const apps = ['Alpha', 'Beta', 'Gamma'].map(name => ({
  ...toAppGalleryItem(galleryPreviewApplications[0]),
  id: name,
  name,
  status: 'running' as const,
  lifecycleStage: 'ready' as const,
  running: true
}))

beforeEach(() => {
  vi.mocked(toast).mockClear()
})

const Fixture = ({ action }: { action: BulkAction }) => {
  const { contextValue } = useAppsListController({
    androidEnabled: true,
    yourApps: apps,
    inventoryFilter: () => true,
    canStop: true,
    canDelete: true,
    currentOwnerUserId: 'preview-owner',
    initialSettings: defaultOrchestratorUiSettings
  })
  return (
    <AppsListProvider value={contextValue}>
      <button
        type='button'
        onClick={contextValue.selectAll}
      >
        Select all
      </button>
      <button
        type='button'
        onClick={() => contextValue.openBulkAction(action)}
      >
        Open confirmation
      </button>
      <output aria-label='Selected IDs'>{[...contextValue.selectedIds].join(', ')}</output>
      <AppsListBulkDialog />
    </AppsListProvider>
  )
}

it.each([
  ['stop', 'Stop'],
  ['delete', 'Delete']
] as const)('keeps the confirmed targets while one %s request runs and reports it once', async (action, verb) => {
  vi.mocked(sendBff).mockResolvedValue({ Alpha: 'temporary-lost', Beta: 'persistent-kept', Gamma: 'runtime-kept' })
  const answered = Promise.withResolvers<void>()
  const refused = actionError({ message: 'Beta is busy.', code: 'conflict' })
  vi.mocked(stopApplicationsAction).mockImplementation(async () => {
    await answered.promise
    const accepted = actionOk({ status: 'running' as const, lifecycleStage: 'stopping' as const, message: null })
    return actionOk([accepted, refused, accepted])
  })
  vi.mocked(deleteApplicationsAction).mockImplementation(async () => {
    await answered.promise
    const accepted = actionOk({ id: 'queued', deleted: false, cleanupQueued: true, removedData: false })
    return actionOk([accepted, refused, accepted])
  })
  render(<Fixture action={action} />, { wrapper: QueryClientWrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open confirmation' }))
  const dialog = await screen.findByRole('dialog', { name: `${verb} 3 selected apps?` })
  const confirm = within(dialog).getByRole('button', { name: `${verb} apps` })
  await waitFor(() => expect(confirm).toBeEnabled())
  fireEvent.click(confirm)
  expect(dialog).toHaveAccessibleName(`${verb} 3 selected apps?`)
  if (action === 'stop') {
    const details = within(dialog).getByText(/Alpha — Stopping deletes the temporary profile/)
    expect(details).toHaveTextContent('Beta — The persistent profile is kept.')
    expect(details).toHaveTextContent('Gamma — The current Android profile and runtime data are kept.')
  } else {
    expect(within(dialog).getByText('Alpha, Beta, Gamma')).toBeInTheDocument()
  }
  expect(toast).not.toHaveBeenCalled()

  await act(() => {
    answered.resolve()
    return answered.promise
  })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const request = action === 'stop' ? stopApplicationsAction : deleteApplicationsAction
  expect(request).toHaveBeenCalledExactlyOnceWith(['Alpha', 'Beta', 'Gamma'])
  expect(screen.getByLabelText('Selected IDs')).toHaveTextContent(/^Beta$/)
  expect(toast).toHaveBeenCalledExactlyOnceWith({
    variant: 'danger',
    title: `Some apps could not be ${action === 'stop' ? 'stopped' : 'deleted'}`,
    description: expect.stringMatching(/^2 succeeded, 1 failed\. .*Beta is busy\.$/) as string
  })
})
