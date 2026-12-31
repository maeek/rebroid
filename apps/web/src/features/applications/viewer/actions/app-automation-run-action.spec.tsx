import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionOk } from '@/shared/actions/action-result'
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
  it('carries entered text and selected startup into shortcut review while keeping secrets in the launcher', async () => {
    const option = {
      ...previewWorkflow,
      inputs: [
        { key: 'city', type: 'text' },
        { key: 'pin', type: 'secret' }
      ],
      inputRevision: 1
    }
    vi.mocked(getBff)
      .mockResolvedValueOnce([option])
      .mockResolvedValueOnce({
        workflows: [option],
        targets: [{ kind: 'managed', id: previewApp.id, name: previewApp.name }],
        missing: {}
      })
    render(<AppAutomationRunAction initialWorkflowId={option.id} />, { wrapper: QueryClientWrapper })
    const launcher = within(await screen.findByRole('dialog', { name: 'Run workflow' }))
    fireEvent.change(await launcher.findByLabelText('city'), { target: { value: 'Denver' } })
    fireEvent.change(launcher.getByLabelText('pin'), { target: { value: 'one launch only' } })
    fireEvent.click(launcher.getByRole('switch', { name: 'Start app if needed' }))
    fireEvent.click(launcher.getByRole('button', { name: 'Save as shortcut' }))
    const editor = within(await screen.findByRole('dialog', { name: 'New shortcut' }))
    expect(await editor.findByLabelText('city')).toHaveValue('Denver')
    expect(editor.getByRole('switch', { name: 'Start app if stopped' })).not.toBeChecked()
    expect(editor.getByRole('switch', { name: 'Review inputs before each run' })).toBeChecked()
    expect(editor.queryByDisplayValue('one launch only')).not.toBeInTheDocument()
    expect(runAutomationAction).not.toHaveBeenCalled()
  })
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
  it('requires a new selection when the requested workflow is no longer available', async () => {
    vi.mocked(getBff).mockResolvedValue([previewWorkflow])
    render(<AppAutomationRunAction initialWorkflowId='no-longer-runnable' />, { wrapper: QueryClientWrapper })
    const dialog = within(await screen.findByRole('dialog', { name: 'Run workflow' }))
    expect(await dialog.findByText(/requested workflow is unavailable/)).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Run workflow' })).toBeDisabled()
    expect(runAutomationAction).not.toHaveBeenCalled()
  })
  it('uses the running app and current profile for accounts without startup or switching permission', async () => {
    permissions = { ...fullPermissions, 'applications:start': false, 'applications:switch-profile': false }
    vi.mocked(getBff).mockResolvedValue([previewWorkflow])
    render(<AppAutomationRunAction />, { wrapper: QueryClientWrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
    const dialog = await screen.findByRole('dialog', { name: 'Run workflow' })
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Workflow' })).toBeEnabled())
    expect(within(dialog).getByRole('combobox', { name: 'Profile' })).toBeDisabled()
    expect(within(dialog).getByRole('switch', { name: 'Start app if needed' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run workflow' }))
    expect(runAutomationAction).toHaveBeenCalledExactlyOnceWith({
      id: previewWorkflow.id,
      input: {
        targetDeviceId: previewApp.id,
        startPolicy: 'require-running',
        useCurrentProfile: true
      }
    })
  })
  it('uses the same profile and start controls as triggers and preserves the execution payload', async () => {
    vi.mocked(getBff).mockResolvedValue([previewWorkflow])
    let fail!: (error: Error) => void
    vi.mocked(runAutomationAction).mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject
        })
    )
    render(<AppAutomationRunAction />, { wrapper: QueryClientWrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
    const dialog = await screen.findByRole('dialog', { name: 'Run workflow' })
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Workflow' })).toBeEnabled())
    expect(within(dialog).getByRole('combobox', { name: 'Profile' })).toHaveTextContent('default')
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Start app if needed' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run workflow' }))
    expect(runAutomationAction).toHaveBeenCalledExactlyOnceWith({
      id: previewWorkflow.id,
      input: {
        targetDeviceId: previewApp.id,
        profileMode: 'persistent',
        profileName: 'default',
        startPolicy: 'require-running'
      }
    })
    expect(within(dialog).getByRole('button', { name: 'Queuing…' })).toBeDisabled()
    expect(within(dialog).getByRole('combobox', { name: 'Workflow' })).toBeDisabled()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).toBeVisible()
    await act(async () => {
      fail(new Error('Unavailable'))
      await Promise.resolve()
    })
    expect(within(dialog).getByRole('button', { name: 'Run workflow' })).toBeEnabled()
    expect(within(dialog).getByRole('switch', { name: 'Start app if needed' })).not.toBeChecked()
  })

  it('submits the revision displayed with input values and clears them when the workflow changed', async () => {
    const option = { ...previewWorkflow, inputs: [{ key: 'pin', type: 'secret' }], inputRevision: 0 }
    vi.mocked(getBff)
      .mockResolvedValueOnce([option])
      .mockResolvedValueOnce([{ ...option, inputs: [{ key: 'pin', type: 'text' }], inputRevision: 1 }])
    vi.mocked(runAutomationAction).mockResolvedValue(actionOk({ staleInputs: true }))
    render(<AppAutomationRunAction />, { wrapper: QueryClientWrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
    const dialog = await screen.findByRole('dialog', { name: 'Run workflow' })
    const field = await within(dialog).findByLabelText('pin')
    fireEvent.change(field, { target: { value: 'fixture' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run workflow' }))
    expect(runAutomationAction).toHaveBeenCalledWith({
      id: option.id,
      input: expect.objectContaining({
        inputs: { pin: 'fixture' },
        inputRevision: 0
      })
    })
    await waitFor(() => expect(within(dialog).getByLabelText('pin')).toHaveAttribute('type', 'text'))
    expect(within(dialog).getByLabelText('pin')).toHaveValue('')
  })

  it('keeps cached workflows searchable on reopen and distinguishes refresh failure from an empty list', async () => {
    const refresh = Promise.withResolvers<unknown[]>()
    vi.mocked(getBff)
      .mockResolvedValueOnce([previewWorkflow])
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValueOnce([])
    render(<AppAutomationRunAction />, { wrapper: QueryClientWrapper })
    const trigger = screen.getByRole('button', { name: 'Run workflow' })
    fireEvent.click(trigger)
    let dialog = await screen.findByRole('dialog', { name: 'Run workflow' })
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Workflow' })).toBeEnabled())
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(trigger)
    dialog = await screen.findByRole('dialog', { name: 'Run workflow' })
    expect(within(dialog).getByRole('combobox', { name: 'Workflow' })).toBeEnabled()
    expect(within(dialog).getByRole('button', { name: 'Run workflow' })).toBeEnabled()

    await act(async () => {
      refresh.reject(new Error('Could not load workflows.'))
      await refresh.promise.catch(() => undefined)
    })
    expect(await within(dialog).findByText('Could not load workflows.')).toBeVisible()
    expect(within(dialog).queryByText(/No workflows are available/)).toBeNull()
    expect(within(dialog).getByRole('combobox', { name: 'Workflow' })).toBeEnabled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByText(/No workflows are available/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Run workflow' })).toBeDisabled()
  })

  it('keeps Run unavailable when no workflows are accessible', async () => {
    vi.mocked(getBff).mockResolvedValue([])
    render(<AppAutomationRunAction />, { wrapper: QueryClientWrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
    const dialog = await screen.findByRole('dialog', { name: 'Run workflow' })
    expect(await within(dialog).findByText(/No workflows are available/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Run workflow' })).toBeDisabled()
    expect(runAutomationAction).not.toHaveBeenCalled()
  })
})
