import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { fullPermissions } from '@/shared/permissions/permissions'
import { previewWorkflow } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AppAutomationRunAction } from './app-automation-run-action'

// The editor loads lazily; preload it so the first open does not race a cold import.
beforeAll(async () => {
  await import('@/features/shortcuts/shortcut-editor')
})

let permissions = fullPermissions

vi.mock('@/features/applications/detail/application-viewer-context', () => ({
  useApplicationViewerContext: () => ({ app: previewApp, permissions, setApp: vi.fn() })
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({ runAutomationAction: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  deleteApplicationProfileAction: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() })
}))

beforeEach(() => {
  permissions = fullPermissions
  vi.resetAllMocks()
})

describe('App run workflow dialog', () => {
  it('reviews the requested saved workflow without submitting it or defaulting to the first option', async () => {
    const requested = { ...previewWorkflow, id: 'selected', name: 'Selected workflow' }
    vi.mocked(getBff).mockResolvedValue([previewWorkflow, requested])
    render(<AppAutomationRunAction initialWorkflowId={requested.id} />, { wrapper: QueryClientWrapper })
    const dialog = within(await screen.findByRole('dialog', { name: 'Run workflow' }))
    await waitFor(() => expect(dialog.getByRole('combobox', { name: 'Workflow' })).toHaveValue('Selected workflow'))
    expect(runAutomationAction).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Run workflow' }))
    expect(runAutomationAction).toHaveBeenCalledWith({
      id: requested.id,
      input: expect.objectContaining({ targetDeviceId: previewApp.id })
    })
  })
})
