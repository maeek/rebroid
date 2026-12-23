import { act, fireEvent, render as renderBase, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  createAutomationTriggerAction,
  deleteAutomationTriggersAction,
  runAutomationTriggerAction,
  runAutomationTriggersAction,
  setAutomationTriggersEnabledAction,
  updateAutomationTriggerAction
} from '@/server/orchestrator/automations/automation-trigger-actions'
import { actionOk, actionError } from '@/shared/actions/action-result'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewWorkflowOption } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationTriggersPage } from './automation-triggers-page'
import { AutomationTriggersPreview, previewTrigger } from './automation-triggers-preview'
import type { AutomationRun } from '@/shared/contracts/automation'

const render = (ui: Parameters<typeof renderBase>[0], options?: Parameters<typeof renderBase>[1]) =>
  renderBase(ui, { wrapper: QueryClientWrapper, ...options })

const push = vi.fn<(href: string) => void>()
const refresh = vi.fn()

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/',
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-trigger-actions', () => ({
  createAutomationTriggerAction: vi.fn(),
  deleteAutomationTriggerAction: vi.fn(),
  deleteAutomationTriggersAction: vi.fn(),
  updateAutomationTriggerAction: vi.fn(),
  setAutomationTriggersEnabledAction: vi.fn(),
  runAutomationTriggerAction: vi.fn(),
  runAutomationTriggersAction: vi.fn()
}))
beforeEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/')
})

const singleTargetPage = (
  <AutomationTriggersPage
    initialApplications={[applicationPreview]}
    targetApps={[applicationPreview]}
    initialAutomations={[previewWorkflowOption]}
    gridQuery={{}}
    triggersPage={{
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
    }}
  />
)

const twoSchedulesPage = (
  <AutomationTriggersPage
    canRun
    initialApplications={[applicationPreview]}
    targetApps={[applicationPreview]}
    initialAutomations={[previewWorkflowOption]}
    gridQuery={{}}
    triggersPage={{
      items: [previewTrigger, { ...previewTrigger, id: 'evening', name: 'Evening inventory' }],
      total: 2,
      page: 1,
      pageSize: 20,
      facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
    }}
  />
)

describe('Triggers editor workflow', () => {
  it('retains a pending sort when submitting a search before navigation finishes', () => {
    render(<AutomationTriggersPreview />)
    fireEvent.click(screen.getByRole('button', { name: 'Name' }))
    const first = new URL(push.mock.lastCall![0], 'https://rebroid.test')
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const search = screen.getByPlaceholderText('Search schedules')
    fireEvent.change(search, { target: { value: 'nightly' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    const next = new URL(push.mock.lastCall![0], 'https://rebroid.test')
    expect(first.searchParams.get('sort')).toBeTruthy()
    expect(next.searchParams.get('sort')).toBe(first.searchParams.get('sort'))
    expect(next.searchParams.get('q')).toBe('nightly')
  })

  it('acknowledges Run now in the row and links the accepted run before refresh', async () => {
    const request = Promise.withResolvers<AutomationRun>()
    vi.mocked(runAutomationTriggerAction).mockReturnValue(request.promise.then(run => actionOk(run)))
    render(<AutomationTriggersPreview />)
    const row = screen.getByRole('row', { name: /Morning inventory/ })
    fireEvent.click(within(row).getByRole('button', { name: 'Open row actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Run now' }))
    expect(within(row).getByText('Queueing…')).toBeVisible()
    expect(screen.getByRole('button', { name: 'New schedule' })).toBeEnabled()
    expect(runAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(previewTrigger.id)

    const { automationId, createdAt, id: automationTriggerId, ownerUserId, targetDeviceId } = previewTrigger
    await act(() => {
      request.resolve({
        id: 'accepted-run',
        automationId,
        automationTriggerId,
        ownerUserId,
        targetDeviceId,
        targetKind: 'managed',
        targetProfileMode: 'persistent',
        targetProfileName: 'default',
        trigger: 'manual',
        status: 'queued',
        createdAt,
        updatedAt: createdAt,
        startedAt: null,
        completedAt: null,
        stepResults: [],
        error: null
      })
      return request.promise
    })
    expect(within(row).getByText('Queued', { exact: true })).toBeVisible()
    expect(within(row).getByRole('link', { name: 'Open run' })).toHaveAttribute(
      'href',
      `/automations/workflows/${automationId}/runs/accepted-run`
    )
  })

  it('runs the selected schedules now in one request, with one summary', async () => {
    const receipt = {
      id: 'accepted-run',
      automationId: 'workflow',
      status: 'queued',
      createdAt: '2026-11-07T10:00:00Z'
    }
    vi.mocked(runAutomationTriggersAction).mockResolvedValue(
      actionOk([
        actionOk(receipt as AutomationRun),
        actionError({ code: 'conflict', message: 'The device is busy.', status: 409 })
      ])
    )
    render(twoSchedulesPage)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select current page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Some schedules could not start' })
      )
    )
    expect(runAutomationTriggersAction).toHaveBeenCalledExactlyOnceWith([previewTrigger.id, 'evening'])
    const started = screen.getByRole('row', { name: /Morning inventory/ })
    expect(within(started).getByRole('link', { name: 'Open run' })).toBeVisible()
    expect(within(started).getByRole('checkbox')).not.toBeChecked()
    expect(within(screen.getByRole('row', { name: /Evening inventory/ })).getByRole('checkbox')).toBeChecked()
  })

  it('leaves out a schedule whose own Run now is still starting', async () => {
    vi.mocked(runAutomationTriggerAction).mockReturnValue(new Promise(() => undefined))
    vi.mocked(runAutomationTriggersAction).mockResolvedValue(actionOk([actionError({ message: 'Try again.' })]))
    render(twoSchedulesPage)
    const row = screen.getByRole('row', { name: /Morning inventory/ })
    fireEvent.click(within(row).getByRole('checkbox'))
    fireEvent.click(within(row).getByRole('button', { name: 'Open row actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Run now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))
    expect(runAutomationTriggersAction).not.toHaveBeenCalled()

    fireEvent.click(within(screen.getByRole('row', { name: /Evening inventory/ })).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))
    expect(runAutomationTriggersAction).toHaveBeenCalledExactlyOnceWith(['evening'])
    await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  })

  it.each([
    [true, inventoryLabels.create, '/machines/new/android'],
    [false, 'View machines', '/machines']
  ])('offers the missing app prerequisite with create permission %s', (canCreateApp, label, href) => {
    render(
      <AutomationTriggersPage
        initialApplications={[]}
        targetApps={[]}
        initialAutomations={[previewWorkflowOption]}
        canCreateApp={canCreateApp}
        gridQuery={{}}
        triggersPage={{
          items: [],
          total: 0,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
        }}
      />
    )
    expect(screen.getByRole('heading', { level: 2, name: 'No schedules yet' })).toBeVisible()
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href)
    expect(screen.queryByRole('link', { name: 'New workflow' })).toBeNull()
  })

  it('opens and consumes the sidebar shortcut while keeping other URL parameters', async () => {
    const { rerender } = render(<AutomationTriggersPreview />)
    expect(screen.queryByRole('dialog')).toBeNull()

    window.history.pushState(null, '', '/automations/schedules?create=1&tag=nightly')
    rerender(<AutomationTriggersPreview />)
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    expect(within(dialog).getByRole('combobox', { name: /Workflow/ })).toHaveValue('')
    expect(within(dialog).getByRole('combobox', { name: /Target device/ })).toHaveValue('')
    expect(within(dialog).getByRole('button', { name: 'Create schedule' })).toBeDisabled()
    expect(window.location.search).toBe('?tag=nightly')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('preselects the saved workflow when creating its schedule', async () => {
    window.history.replaceState(null, '', '/automations/schedules?create=1&workflow=preview-workflow')
    render(<AutomationTriggersPreview />)
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    expect(within(dialog).getByRole('combobox', { name: /Workflow/ })).toHaveValue('Daily inventory check')
    expect(window.location.search).toBe('')
  })

  it('saves the selected app, profile, schedule, and start policy with the existing contract', async () => {
    vi.mocked(createAutomationTriggerAction).mockResolvedValue(actionOk(previewTrigger))
    render(singleTargetPage)
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }))
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    expect(within(dialog).getByRole('combobox', { name: /Workflow/ })).toHaveValue('Daily inventory check')
    expect(within(dialog).getByRole('combobox', { name: 'Profile' })).toBeVisible()
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: 'Nightly check' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), {
      target: { value: '  Check stock overnight.  ' }
    })
    const startup = within(dialog).getByRole('switch', { name: 'Start app if needed' })
    expect(startup).toBeChecked()
    fireEvent.click(startup)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create schedule' }))
    await waitFor(() =>
      expect(createAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          name: 'Nightly check',
          description: 'Check stock overnight.',
          targetDeviceId: applicationPreview.id,
          profileMode: 'persistent',
          profileName: 'default',
          enabled: true,
          triggerType: 'schedule',
          triggerConfig: { cronExpression: '0 3 * * *', startPolicy: 'require-running' }
        })
      )
    )
  })

  it('searches workflow context and app identifiers, reuses tags, and creates new tags explicitly', async () => {
    vi.mocked(createAutomationTriggerAction).mockResolvedValue(actionOk(previewTrigger))
    render(<AutomationTriggersPreview />)
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }))
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    const workflow = within(dialog).getByRole('combobox', { name: /Workflow/ })
    fireEvent.click(workflow)
    fireEvent.input(workflow, { target: { value: 'warehouse' } })
    fireEvent.click(await screen.findByRole('option', { name: /Reconcile warehouse/ }))
    expect(within(dialog).getByText(/Reconcile warehouse inventory/)).toBeVisible()

    const app = within(dialog).getByRole('combobox', { name: /Target device/ })
    fireEvent.click(app)
    fireEvent.input(app, { target: { value: 'reports-app' } })
    fireEvent.click(await screen.findByRole('option', { name: /Reports worker/ }))
    expect(app).toHaveValue('Reports worker')

    const tags = within(dialog).getByRole('combobox', { name: 'Tags' })
    fireEvent.click(tags)
    fireEvent.input(tags, { target: { value: 'smoke' } })
    expect(screen.queryByRole('option', { name: /Create/ })).toBeNull()
    fireEvent.click(await screen.findByRole('option', { name: 'smoke' }))
    expect(within(dialog).getByRole('button', { name: 'Remove smoke' })).toBeVisible()
    fireEvent.click(tags)
    fireEvent.input(tags, { target: { value: 'Release QA' } })
    fireEvent.click(await screen.findByRole('option', { name: 'Create “Release QA”' }))
    expect(await within(dialog).findByRole('button', { name: 'Remove Release QA' })).toBeVisible()
    expect(createAutomationTriggerAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('textbox', { name: /Name/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create schedule' }))
    await waitFor(() =>
      expect(createAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          automationId: 'warehouse-workflow',
          targetDeviceId: 'reports-app',
          tags: [
            { name: 'smoke', color: '#64748b' },
            { name: 'Release QA', color: '#64748b' }
          ]
        })
      )
    )
  })

  it('loads a saved description when editing', async () => {
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(previewTrigger))
    render(<AutomationTriggersPreview />)
    fireEvent.click(screen.getByRole('button', { name: 'Morning inventory' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit schedule' })
    const description = within(dialog).getByRole('textbox', { name: 'Description' })
    expect(description).toHaveValue(previewTrigger.description)
    fireEvent.change(description, { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateAutomationTriggerAction).toHaveBeenCalledWith(previewTrigger.id, { description: null })
    )
  })

  it('blocks saving a trigger whose workflow is no longer available', async () => {
    render(
      <AutomationTriggersPage
        initialApplications={[applicationPreview]}
        targetApps={[applicationPreview]}
        initialAutomations={[]}
        triggersPage={{
          items: [previewTrigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
        }}
        gridQuery={{}}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Morning inventory' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit schedule' })
    expect(within(dialog).getByRole('combobox', { name: /Workflow/ })).toHaveAccessibleDescription(
      /no longer available/
    )
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(createAutomationTriggerAction).not.toHaveBeenCalled()
    expect(updateAutomationTriggerAction).not.toHaveBeenCalled()
  })

  it('keeps a visible former target in the grid and requires an owned replacement to save', async () => {
    const replacement = { ...applicationPreview, id: 'owned', name: 'Owned worker' }
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(previewTrigger))
    render(
      <AutomationTriggersPage
        initialApplications={[applicationPreview, replacement]}
        targetApps={[replacement]}
        initialAutomations={[previewWorkflowOption]}
        triggersPage={{
          items: [previewTrigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
        }}
        gridQuery={{}}
      />
    )
    expect(screen.getByRole('link', { name: applicationPreview.name })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Morning inventory' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit schedule' }))
    const target = dialog.getByRole('combobox', { name: /Target device/ })
    expect(target).toHaveAccessibleDescription(/no longer available/)
    const save = dialog.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    fireEvent.click(target)
    fireEvent.input(target, { target: { value: 'Owned worker' } })
    fireEvent.click(await screen.findByRole('option', { name: /Owned worker/ }))
    fireEvent.click(save)
    await waitFor(() =>
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(previewTrigger.id, {
        targetDeviceId: 'owned'
      })
    )
  })

  it('keeps a schedule editable after its workflow changed to virtual machines, but not on another device', async () => {
    const other = { ...applicationPreview, id: 'owned', name: 'Owned worker' }
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(previewTrigger))
    render(
      <AutomationTriggersPage
        initialApplications={[applicationPreview]}
        targetApps={[applicationPreview, other]}
        initialAutomations={[
          { ...previewWorkflowOption, machineInputs: [{ key: 'machine', type: 'virtual-machine' }] }
        ]}
        triggersPage={{
          items: [previewTrigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
        }}
        gridQuery={{}}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: previewTrigger.name }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit schedule' }))
    expect(dialog.getByText('Schedules, webhooks and shortcuts run workflows on devices.')).toBeVisible()
    const save = dialog.getByRole('button', { name: 'Save changes' })
    const target = dialog.getByRole('combobox', { name: /Target device/ })
    const choose = async (name: string) => {
      fireEvent.click(target)
      fireEvent.input(target, { target: { value: name } })
      fireEvent.click(await screen.findByRole('option', { name: new RegExp(name) }))
    }
    await choose('Owned worker')
    expect(save).toBeDisabled()
    await choose(applicationPreview.name)
    fireEvent.click(dialog.getByRole('switch', { name: /^Enabled/ }))
    fireEvent.click(save)
    await waitFor(() =>
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(previewTrigger.id, {
        enabled: !previewTrigger.enabled
      })
    )
  })

  it.each([true, false])('repairs obsolete overrides with current text inputs present: %s', async hasTextInput => {
    const trigger = {
      ...previewTrigger,
      inputRevision: 7,
      triggerConfig: {
        ...previewTrigger.triggerConfig,
        inputs: { oldName: 'outdated', pin: 'old text', ...(hasTextInput && { region: 'west' }) }
      }
    }
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(trigger))
    render(
      <AutomationTriggersPage
        initialApplications={[applicationPreview]}
        targetApps={[applicationPreview]}
        initialAutomations={[
          {
            ...previewWorkflowOption,
            inputs: [
              { key: 'pin', type: 'secret' },
              ...(hasTextInput
                ? [
                    { key: 'region', type: 'text' as const },
                    { key: 'newName', type: 'text' as const }
                  ]
                : [])
            ]
          }
        ]}
        triggersPage={{
          items: [trigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
        }}
        gridQuery={{}}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: previewTrigger.name }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit schedule' }))
    expect(dialog.getByText('This workflow no longer accepts text for oldName, pin.')).toBeVisible()
    expect(dialog.queryByDisplayValue('old text')).toBeNull()
    if (hasTextInput) fireEvent.change(dialog.getByRole('textbox', { name: 'newName' }), { target: { value: 'ready' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Remove obsolete overrides' }))
    expect(dialog.queryByText('Obsolete text overrides')).toBeNull()
    expect(updateAutomationTriggerAction).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(trigger.id, {
        inputRevision: 7,
        triggerConfig: { inputs: hasTextInput ? { region: 'west', newName: 'ready' } : {} }
      })
    )
  })

  it('names obsolete saved secrets and submits only confirmed removals with their trigger revision', async () => {
    const trigger = { ...previewTrigger, configuredSecrets: ['retired'], inputRevision: 9 }
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(trigger))
    render(
      <AutomationTriggersPage
        initialApplications={[applicationPreview]}
        targetApps={[applicationPreview]}
        initialAutomations={[previewWorkflowOption]}
        triggersPage={{
          items: [trigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
        }}
        gridQuery={{}}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: previewTrigger.name }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit schedule' }))
    const remove = dialog.getByRole('button', { name: 'Remove obsolete secrets' })
    fireEvent.click(remove)
    const confirmation = await screen.findByRole('dialog', { name: 'Remove obsolete secrets?' })
    expect(within(confirmation).getByText(/saved overrides for retired/)).toBeVisible()
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(confirmation).not.toBeInTheDocument())
    expect(remove).toBeVisible()
    fireEvent.click(remove)
    const next = await screen.findByRole('dialog', { name: 'Remove obsolete secrets?' })
    fireEvent.click(within(next).getByRole('button', { name: 'Remove secrets' }))
    await waitFor(() => expect(next).not.toBeInTheDocument())
    expect(dialog.queryByText('Obsolete secret overrides')).toBeNull()
    expect(updateAutomationTriggerAction).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith(trigger.id, {
        inputRevision: 9,
        secretChanges: { retired: null }
      })
    )
  })

  it('locks the editor while saving and keeps its draft after failure', async () => {
    let fail!: (error: Error) => void
    vi.mocked(createAutomationTriggerAction).mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject
        })
    )
    render(singleTargetPage)
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }))
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create schedule' }))
    expect(within(dialog).getByRole('button', { name: 'Creating…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(within(dialog).getByRole('combobox', { name: /Target device/ })).toBeDisabled()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).toBeVisible()
    await act(async () => {
      fail(new Error('Unavailable'))
      await Promise.resolve()
    })
    expect(within(dialog).getByRole('textbox', { name: /Name/ })).toHaveValue(
      'Daily inventory check on Inventory worker'
    )
    expect(within(dialog).getByRole('button', { name: 'Create schedule' })).toBeEnabled()
  })

  it('keeps bulk enable/disable actions pending until the operation finishes', async () => {
    let finish!: () => void
    vi.mocked(setAutomationTriggersEnabledAction).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = () => resolve(actionOk([actionOk(previewTrigger)]))
        })
    )
    render(<AutomationTriggersPreview />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select current page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
    expect(screen.getByRole('button', { name: 'Disabling…' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Select current page' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select current page' }))
    expect(screen.getByRole('checkbox', { name: 'Select current page' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(setAutomationTriggersEnabledAction).toHaveBeenCalledExactlyOnceWith([previewTrigger.id], false)
    await act(async () => {
      finish()
      await Promise.resolve()
    })
    expect(screen.getByRole('checkbox', { name: 'Select current page' })).not.toBeChecked()
    // The change refreshes the page itself.
    expect(refresh).not.toHaveBeenCalled()
  })

  it('rereads the page after a lost bulk request, which may have changed schedules', async () => {
    vi.mocked(setAutomationTriggersEnabledAction).mockRejectedValue(new Error('Offline'))
    render(<AutomationTriggersPreview />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select current page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(screen.getByRole('checkbox', { name: 'Select current page' })).toBeChecked()
  })

  it('keeps unsuccessful bulk updates selected and shows their support reference', async () => {
    vi.mocked(setAutomationTriggersEnabledAction).mockResolvedValue(
      actionOk([actionError({ message: 'Try again.' }, 'trigger-ref')])
    )
    render(<AutomationTriggersPreview />)
    const selection = screen.getByRole('checkbox', { name: 'Select current page' })
    fireEvent.click(selection)
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'danger',
          description: 'Something went wrong. Try again. Reference: trigger-ref'
        })
      )
    )
    expect(screen.getByRole('checkbox', { name: 'Select current page' })).toBeChecked()
  })

  it('confirms bulk deletion and prevents closing or repeating a pending request', async () => {
    let finish!: () => void
    vi.mocked(deleteAutomationTriggersAction).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = () => resolve(actionOk([actionOk(previewTrigger)]))
        })
    )
    render(<AutomationTriggersPreview />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select current page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete 1 selected schedule?' })
    expect(deleteAutomationTriggersAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete schedules' }))
    expect(within(dialog).getByRole('button', { name: 'Deleting…' })).toBeDisabled()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).toBeVisible()
    expect(deleteAutomationTriggersAction).toHaveBeenCalledExactlyOnceWith([previewTrigger.id])
    await act(async () => {
      finish()
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
