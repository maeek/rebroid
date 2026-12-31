import { runFailures } from '@rebroid/core/automation/run-failures'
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
import type { AutomationRun, AutomationTrigger } from '@/shared/contracts/automation'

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

const named = ({ id, name }: { id: string; name: string }) => ({ kind: 'managed' as const, id, name })

const singleTargetPage = (
  <AutomationTriggersPage
    machines={[named(applicationPreview)]}
    hostedMachines={[]}
    targetApps={[applicationPreview]}
    initialAutomations={[previewWorkflowOption]}
    gridQuery={{}}
    triggersPage={{
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      facets: { tags: [], targetDeviceIds: [] }
    }}
  />
)

const twoSchedulesPage = (
  <AutomationTriggersPage
    canRun
    machines={[named(applicationPreview)]}
    hostedMachines={[]}
    targetApps={[applicationPreview]}
    initialAutomations={[previewWorkflowOption]}
    gridQuery={{}}
    triggersPage={{
      items: [previewTrigger, { ...previewTrigger, id: 'evening', name: 'Evening inventory' }],
      total: 2,
      page: 1,
      pageSize: 20,
      facets: { tags: [], targetDeviceIds: [] }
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
        machines={[]}
        hostedMachines={[]}
        targetApps={[]}
        initialAutomations={[previewWorkflowOption]}
        canCreateApp={canCreateApp}
        gridQuery={{}}
        triggersPage={{
          items: [],
          total: 0,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [] }
        }}
      />
    )
    expect(screen.getByRole('heading', { level: 2, name: 'No schedules yet' })).toBeVisible()
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href)
    expect(screen.queryByRole('link', { name: 'New workflow' })).toBeNull()
  })

  it.each([
    [{}, 'View containers', '/admin/docker/containers'],
    [{ docker: 'dockerOff' as const }, 'View machines', '/machines']
  ])('leads to the containers when only those can be scheduled and they can be opened: %j', (missing, label, href) => {
    render(
      <AutomationTriggersPage
        machines={[]}
        hostedMachines={[]}
        targetApps={[]}
        missing={missing}
        initialAutomations={[{ ...previewWorkflowOption, machineInputs: [{ key: 'machine', type: 'docker' }] }]}
        gridQuery={{}}
        triggersPage={{ items: [], total: 0, page: 1, pageSize: 20, facets: { tags: [], targetDeviceIds: [] } }}
      />
    )
    expect(screen.getByText('There is no machine to schedule a workflow on.')).toBeVisible()
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href)
  })

  it('opens and consumes the sidebar shortcut while keeping other URL parameters', async () => {
    const { rerender } = render(<AutomationTriggersPreview />)
    expect(screen.queryByRole('dialog')).toBeNull()

    window.history.pushState(null, '', '/automations/schedules?create=1&tag=nightly')
    rerender(<AutomationTriggersPreview />)
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    expect(within(dialog).getByRole('combobox', { name: /Workflow/ })).toHaveValue('')
    expect(within(dialog).getByRole('combobox', { name: /^Machine/ })).toHaveValue('')
    expect(within(dialog).getByRole('button', { name: 'Create schedule' })).toBeDisabled()
    expect(window.location.search).toBe('?tag=nightly')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it.each([
    [true, 'dialog'],
    [false, 'bottom drawer']
  ])('shows the form as the viewport asks: desktop %s, a %s', async desktop => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: desktop,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
    try {
      render(<AutomationTriggersPreview />)
      const open = screen.getByRole('button', { name: 'New schedule' })
      open.focus()
      fireEvent.click(open)
      const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
      expect(dialog.getAttribute('data-slot') === 'dialog-content').toBe(desktop)
      expect(dialog).toHaveAttribute('data-editor-dialog')

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(open).toHaveFocus()
    } finally {
      vi.unstubAllGlobals()
    }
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
          target: { kind: 'device', id: applicationPreview.id },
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

    const app = within(dialog).getByRole('combobox', { name: /^Machine/ })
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
          target: { kind: 'device', id: 'reports-app' },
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
      expect(updateAutomationTriggerAction).toHaveBeenCalledWith({
        id: previewTrigger.id,
        input: { description: null }
      })
    )
  })

  it('blocks saving a trigger whose workflow is no longer available', async () => {
    render(
      <AutomationTriggersPage
        machines={[named(applicationPreview)]}
        hostedMachines={[]}
        targetApps={[applicationPreview]}
        initialAutomations={[]}
        triggersPage={{
          items: [previewTrigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [] }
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

  it('keeps a former target in the grid and the form, and saves an owned replacement', async () => {
    const replacement = { ...applicationPreview, id: 'owned', name: 'Owned worker' }
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(previewTrigger))
    render(
      <AutomationTriggersPage
        machines={[named(applicationPreview), named(replacement)]}
        hostedMachines={[]}
        targetApps={[replacement]}
        initialAutomations={[previewWorkflowOption]}
        triggersPage={{
          items: [previewTrigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [] }
        }}
        gridQuery={{}}
      />
    )
    expect(screen.getByRole('link', { name: applicationPreview.name })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Morning inventory' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit schedule' }))
    const target = dialog.getByRole('combobox', { name: /^Machine/ })
    expect(target).toHaveAccessibleDescription(/not available/)
    const save = dialog.getByRole('button', { name: 'Save changes' })
    expect(save).toBeEnabled()
    fireEvent.click(target)
    fireEvent.input(target, { target: { value: 'Owned worker' } })
    fireEvent.click(await screen.findByRole('option', { name: /Owned worker/ }))
    fireEvent.click(save)
    await waitFor(() =>
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith({
        id: previewTrigger.id,
        input: {
          target: { kind: 'device', id: 'owned' }
        }
      })
    )
  })

  describe('on virtual machines', () => {
    const onMachines = {
      ...previewWorkflowOption,
      machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }]
    }
    const lab = {
      kind: 'virtual-machine' as const,
      hostId: 'lab',
      hostName: 'Lab host',
      id: 'uuid',
      name: 'Build server',
      icon: null
    }
    // The same UUID on another host is another machine.
    const copy = { ...lab, hostId: 'attic', hostName: 'Attic host', name: 'Copied server' }
    const choices = [lab, copy].map(machine => ({ ...machine, description: machine.hostName }))
    const onLab = { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' } as const
    const page = (props: Partial<Parameters<typeof AutomationTriggersPage>[0]>) => (
      <AutomationTriggersPage
        machines={[named(applicationPreview), lab, copy]}
        targetApps={[applicationPreview]}
        hostedMachines={choices}
        initialAutomations={[onMachines]}
        triggersPage={{
          items: [],
          total: 0,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [] }
        }}
        gridQuery={{}}
        {...props}
      />
    )
    const listed = (...items: AutomationTrigger[]) => ({
      triggersPage: {
        items,
        total: items.length,
        page: 1,
        pageSize: 20,
        facets: { tags: [], targetDeviceIds: [] }
      }
    })
    const nightly: AutomationTrigger = {
      ...previewTrigger,
      targetDeviceId: 'uuid',
      target: onLab,
      profileMode: null,
      profileName: null,
      triggerConfig: { cronExpression: '0 9 * * *' }
    }
    const openForm = async (name: string, title: string) => {
      fireEvent.click(screen.getByRole('button', { name }))
      return within(await screen.findByRole('dialog', { name: title }))
    }
    const choose = async (field: HTMLElement, name: RegExp) => {
      fireEvent.click(field)
      fireEvent.click(await screen.findByRole('option', { name }))
    }

    it('requires a machine of the type and takes nothing of a device', async () => {
      vi.mocked(createAutomationTriggerAction).mockResolvedValue(actionOk(nightly))
      render(page({}))
      const dialog = await openForm('New schedule', 'New schedule')
      const field = dialog.getByRole('combobox', { name: /^Machine/ })
      const create = dialog.getByRole('button', { name: 'Create schedule' })
      expect(create).toBeDisabled()
      fireEvent.click(field)
      expect((await screen.findAllByRole('option')).map(option => option.textContent)).toEqual([
        'Build serverLab host',
        'Copied serverAttic host'
      ])
      fireEvent.click(screen.getByRole('option', { name: /^Copied server/ }))
      expect(dialog.queryByRole('combobox', { name: 'Profile' })).toBeNull()
      expect(dialog.queryByRole('switch', { name: 'Start app if needed' })).toBeNull()
      expect(dialog.getByRole('textbox', { name: /Name/ })).toHaveValue('Daily inventory check on Copied server')
      fireEvent.click(create)
      await waitFor(() => expect(createAutomationTriggerAction).toHaveBeenCalledOnce())
      const [saved] = vi.mocked(createAutomationTriggerAction).mock.calls[0]
      expect(saved.target).toEqual({ ...onLab, hostId: 'attic' })
      expect(saved.triggerConfig).toEqual({ cronExpression: '0 3 * * *' })
      expect(Object.keys(saved)).not.toEqual(expect.arrayContaining(['profileMode']))
    })

    it('names and links the machine with its host, and only the machine of that host', () => {
      render(page(listed(nightly)))
      const row = within(screen.getByRole('row', { name: /Morning inventory/ }))
      expect(row.getByRole('link', { name: 'Build server' })).toHaveAttribute('href', '/machines/vm/lab/uuid')
      expect(row.getByText('Lab host')).toBeVisible()
      expect(row.queryByText(/persistent/)).toBeNull()
    })

    it('says when and why the last tick was skipped, and not when the last run was', () => {
      const lastError = runFailures.hostAway
      const times = { lastRunAt: '2026-11-08T09:00:00Z', lastSkippedAt: '2026-11-10T09:00:00Z' }
      render(page(listed({ ...nightly, ...times, lastStatus: 'failed', lastRunId: null, lastError })))
      expect(screen.getByText('The host of the virtual machine was not connected.')).toBeVisible()
      expect(screen.getByText('Skipped')).toBeVisible()
      expect(screen.queryByText('Failed')).toBeNull()
      expect(screen.getByText(/Nov 10, 2026/)).toBeVisible()
      expect(screen.queryByText(/Nov 8, 2026/)).toBeNull()
      expect(screen.queryByRole('link', { name: 'Open run history' })).toBeNull()
    })

    it('asks for a machine of the new type after the workflow changed it, and keeps the schedule editable', async () => {
      vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(nightly))
      render(page(listed(previewTrigger)))
      let dialog = await openForm('Morning inventory', 'Edit schedule')
      const field = dialog.getByRole('combobox', { name: /^Machine/ })
      expect(field).toHaveValue('')
      expect(field).toHaveAccessibleDescription(/now runs on virtual machines/)
      fireEvent.click(dialog.getByRole('switch', { name: /^Enabled/ }))
      fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }))
      await waitFor(() =>
        expect(updateAutomationTriggerAction).toHaveBeenLastCalledWith({
          id: previewTrigger.id,
          input: { enabled: false }
        })
      )
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      dialog = await openForm('Morning inventory', 'Edit schedule')
      await choose(dialog.getByRole('combobox', { name: /^Machine/ }), /^Build server/)
      fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }))
      await waitFor(() =>
        expect(updateAutomationTriggerAction).toHaveBeenLastCalledWith({
          id: previewTrigger.id,
          input: { target: onLab }
        })
      )
    })

    it('gives a device its profile and start option when the workflow is for Android again', async () => {
      vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(nightly))
      render(page({ ...listed(nightly), initialAutomations: [previewWorkflowOption] }))
      const dialog = await openForm('Morning inventory', 'Edit schedule')
      const field = dialog.getByRole('combobox', { name: /^Machine/ })
      expect(field).toHaveAccessibleDescription(/now runs on devices/)
      await choose(field, new RegExp(`^${applicationPreview.name}`))
      fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }))
      await waitFor(() =>
        expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith({
          id: previewTrigger.id,
          input: {
            target: { kind: 'device', id: applicationPreview.id },
            profileMode: 'persistent',
            profileName: 'default',
            triggerConfig: { startPolicy: 'start-if-needed' }
          }
        })
      )
    })

    it('keeps the machine only while the chosen workflow can run on it', async () => {
      const android = { ...previewWorkflowOption, id: 'android', name: 'Phone check' }
      const other = { ...onMachines, id: 'other', name: 'Reboot server' }
      render(page({ initialAutomations: [onMachines, android, other] }))
      const dialog = await openForm('New schedule', 'New schedule')
      const workflow = dialog.getByRole('combobox', { name: /Workflow/ })
      const field = dialog.getByRole('combobox', { name: /^Machine/ })
      expect(field).toBeDisabled()
      await choose(workflow, /^Daily inventory check/)
      await choose(field, /^Build server/)
      await choose(workflow, /^Reboot server/)
      expect(field).toHaveValue('Build server')
      // The only device is chosen for a workflow that runs on devices.
      await choose(workflow, /^Phone check/)
      expect(dialog.getByRole('combobox', { name: /^Machine/ })).toHaveValue(applicationPreview.name)
      expect(dialog.getByRole('textbox', { name: /Name/ })).toHaveValue(`Phone check on ${applicationPreview.name}`)
    })

    it('can be edited while the virtual machines cannot be read', async () => {
      vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(nightly))
      render(page({ ...listed(nightly), hostedMachines: [], missing: { 'virtual-machine': 'failed' } }))
      const dialog = await openForm('Morning inventory', 'Edit schedule')
      expect(dialog.getByText('Could not load virtual machines')).toBeVisible()
      expect(dialog.queryByText(/not available/)).toBeNull()
      fireEvent.click(dialog.getByRole('button', { name: 'Retry' }))
      expect(refresh).toHaveBeenCalledOnce()
      expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    })

    it('filters by the machine and its host', async () => {
      render(page(listed(nightly)))
      fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
      await choose(await screen.findByRole('combobox', { name: 'Target machine' }), /^Copied server/)
      const { searchParams } = new URL(push.mock.lastCall![0], 'https://rebroid.test')
      expect([searchParams.get('targetHostId'), searchParams.get('targetDeviceId')]).toEqual(['attic', 'uuid'])
    })
  })

  describe('on containers', () => {
    const onContainers = { ...previewWorkflowOption, machineInputs: [{ key: 'machine', type: 'docker' as const }] }
    const container = { kind: 'container' as const, id: 'db', containerId: 'c1', name: 'db' }
    const nightly: AutomationTrigger = {
      ...previewTrigger,
      targetDeviceId: 'db',
      target: { kind: 'container', name: 'db' },
      profileMode: null,
      profileName: null,
      triggerConfig: { cronExpression: '0 9 * * *' }
    }
    const page = (props: Partial<Parameters<typeof AutomationTriggersPage>[0]>) => (
      <AutomationTriggersPage
        machines={[container]}
        targetApps={[]}
        hostedMachines={[{ ...container, description: 'postgres:18' }]}
        initialAutomations={[onContainers]}
        triggersPage={{
          items: [nightly],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [] }
        }}
        gridQuery={{}}
        {...props}
      />
    )
    const openForm = async (name: string, title: string) => {
      fireEvent.click(screen.getByRole('button', { name }))
      return within(await screen.findByRole('dialog', { name: title }))
    }

    it('names the container and the one that was picked, and takes nothing of a device', async () => {
      vi.mocked(createAutomationTriggerAction).mockResolvedValue(actionOk(nightly))
      render(page({}))
      const dialog = await openForm('New schedule', 'New schedule')
      const field = dialog.getByRole('combobox', { name: /^Machine/ })
      fireEvent.click(field)
      fireEvent.click(await screen.findByRole('option', { name: /^db/ }))
      expect(field).toHaveAccessibleDescription('The schedule uses the container that has this name when it runs.')
      expect(dialog.queryByRole('combobox', { name: 'Profile' })).toBeNull()
      fireEvent.click(dialog.getByRole('button', { name: 'Create schedule' }))
      await waitFor(() => expect(createAutomationTriggerAction).toHaveBeenCalledOnce())
      const [created] = vi.mocked(createAutomationTriggerAction).mock.calls[0]
      expect(created).toMatchObject({ target: { kind: 'container', name: 'db', id: 'c1' } })
    })

    it('keeps a stored name that no container has now', async () => {
      render(page({ machines: [], hostedMachines: [] }))
      const dialog = await openForm('Morning inventory', 'Edit schedule')
      const field = dialog.getByRole('combobox', { name: /^Machine/ })
      expect(field).toHaveValue('db')
      expect(field).toHaveAccessibleDescription(
        'No available container has this name now. The schedule uses the container that has this name when it runs.'
      )
      expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    })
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
        machines={[named(applicationPreview)]}
        hostedMachines={[]}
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
          facets: { tags: [], targetDeviceIds: [] }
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
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith({
        id: trigger.id,
        input: {
          inputRevision: 7,
          triggerConfig: { inputs: hasTextInput ? { region: 'west', newName: 'ready' } : {} }
        }
      })
    )
  })

  it('names obsolete saved secrets and submits only confirmed removals with their trigger revision', async () => {
    const trigger = { ...previewTrigger, configuredSecrets: ['retired'], inputRevision: 9 }
    vi.mocked(updateAutomationTriggerAction).mockResolvedValue(actionOk(trigger))
    render(
      <AutomationTriggersPage
        machines={[named(applicationPreview)]}
        hostedMachines={[]}
        targetApps={[applicationPreview]}
        initialAutomations={[previewWorkflowOption]}
        triggersPage={{
          items: [trigger],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [] }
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
      expect(updateAutomationTriggerAction).toHaveBeenCalledExactlyOnceWith({
        id: trigger.id,
        input: {
          inputRevision: 9,
          secretChanges: { retired: null }
        }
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
    expect(within(dialog).getByRole('combobox', { name: /^Machine/ })).toBeDisabled()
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
