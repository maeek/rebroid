import type { ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { createScheduledTaskAction, updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { ScheduledTasksPage } from './scheduled-tasks-page'
import { schedulerPreviewActions, schedulerPreviewTasks } from './scheduled-tasks-preview'
import type { ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'
import type { VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

vi.mock('next/navigation', async () => ({
  usePathname: () => '/admin/system/maintenance-tasks',
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/scheduled-tasks/actions', () => ({
  createScheduledTaskAction: vi.fn(),
  deleteScheduledTaskAction: vi.fn(),
  deleteScheduledTasksAction: vi.fn(),
  runScheduledTaskNowAction: vi.fn(),
  setScheduledTasksEnabledAction: vi.fn(),
  updateScheduledTaskAction: vi.fn()
}))

const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

const build = (uuid: string, name: string, displayName: string | null, state = 'shutoff'): VirtualMachineSummary =>
  ({ hostId: 'local', uuid, name, displayName, state, stateReason: 'unknown' }) as VirtualMachineSummary
const buildMachine = build('a0000000-0000-4000-8000-000000000001', 'build-01', 'Build machine', 'running')
const testMachine = build('a0000000-0000-4000-8000-000000000002', 'test-02', null)
const list = {
  hosts: [{ hostId: 'local', name: 'This computer', kind: 'local', state: 'connected', available: true, stale: false }],
  machines: [buildMachine, testMachine]
} as unknown as VirtualMachineList

const actions: ScheduledTaskAction[] = [
  ...schedulerPreviewActions,
  {
    type: 'start_virtual_machine',
    label: 'Start virtual machine',
    description: 'Start a chosen machine.',
    capability: 'feature.virtual-machines'
  },
  {
    type: 'shut_down_virtual_machine',
    label: 'Shut down virtual machine',
    description: 'Shut a machine down.',
    capability: 'feature.virtual-machines'
  }
]
const machineTask = (patch: Partial<ScheduledTask> = {}): ScheduledTask => ({
  ...schedulerPreviewTasks[0],
  id: 'vm-task',
  name: 'Morning start',
  kind: 'custom',
  predefinedKey: null,
  actionType: 'start_virtual_machine',
  payload: { hostId: 'local', uuid: buildMachine.uuid },
  ...patch
})

const renderPage = (tasks: ScheduledTask[], locale?: 'pl') => {
  const page = (
    <ScheduledTasksPage
      initialActions={actions}
      initialTasks={tasks}
    />
  )
  return locale ? renderWithLocale(page, locale, { wrapper: QueryClientWrapper }) : render(page)
}

const choose = (dialog: HTMLElement, name: string, option: string | RegExp) => {
  fireEvent.click(within(dialog).getByRole('combobox', { name }))
  const item = screen.getByRole('option', { name: option })
  fireEvent.pointerDown(item, { pointerType: 'mouse' })
  fireEvent.click(item)
}

describe('scheduler machine picker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getBff).mockResolvedValue(list)
  })

  it('creates a start task for the picked machine', async () => {
    vi.mocked(createScheduledTaskAction).mockResolvedValue(actionOk(machineTask()))
    renderPage([])
    fireEvent.click(screen.getAllByRole('button', { name: 'New task' })[0])
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'Morning start' } })
    expect(within(dialog).queryByRole('combobox', { name: /Machine/ })).toBeNull()
    choose(dialog, 'Action', 'Start virtual machine')

    const submit = within(dialog).getByRole('button', { name: 'Create task' })
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: /Machine/ })).toBeEnabled())
    expect(submit).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('combobox', { name: /Machine/ }))
    const option = await screen.findByRole('option', { name: /Build machine/ })
    expect(option).toHaveTextContent('build-01 · This computer · Running')
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)

    await waitFor(() =>
      expect(createScheduledTaskAction).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'start_virtual_machine',
          payload: { hostId: 'local', uuid: buildMachine.uuid }
        })
      )
    )
  })

  it('searches the machines by their libvirt name', async () => {
    renderPage([machineTask()])
    fireEvent.click(screen.getByRole('button', { name: 'Morning start' }))
    const dialog = await screen.findByRole('dialog')
    const field = await screen.findByRole('combobox', { name: /Machine/ })
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('Build machine')
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: 'test-02' } })
    expect(await screen.findByRole('option', { name: /test-02/ })).toBeVisible()
    expect(screen.queryByRole('option', { name: /Build machine/ })).toBeNull()
    expect(dialog).toBeVisible()
  })

  it('opens an existing task on its machine and saves a different one', async () => {
    vi.mocked(updateScheduledTaskAction).mockResolvedValue(actionOk(machineTask()))
    renderPage([machineTask()])
    const row = screen.getByRole('row', { name: /Morning start/ })
    expect(await within(row).findByText('Build machine')).toBeVisible()
    fireEvent.click(within(row).getByRole('button', { name: 'Morning start' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByRole('combobox', { name: /Machine/ })
    await waitFor(() => expect(field).toHaveValue('Build machine'))
    fireEvent.click(field)
    const option = await screen.findByRole('option', { name: /test-02/ })
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateScheduledTaskAction).toHaveBeenCalledWith({
        id: 'vm-task',
        input: {
          payload: { hostId: 'local', uuid: testMachine.uuid }
        }
      })
    )
  })

  it('shows a task whose machine is gone as not found, in the table and the form', async () => {
    const gone = machineTask({ payload: { hostId: 'local', uuid: 'a0000000-0000-4000-8000-0000000000ff' } })
    renderPage([gone])
    const row = screen.getByRole('row', { name: /Morning start/ })
    const notFound = await within(row).findByText('Machine not found')
    expect(notFound).toHaveClass('text-danger')
    fireEvent.click(within(row).getByRole('button', { name: 'Morning start' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/no longer listed on its host/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('does not call a machine missing while its host has not been read yet', async () => {
    vi.mocked(getBff).mockResolvedValue({
      hosts: [{ ...list.hosts[0], available: false }],
      machines: []
    } as unknown as VirtualMachineList)
    renderPage([machineTask()])
    await waitFor(() => expect(getBff).toHaveBeenCalled())
    expect(screen.queryByText('Machine not found')).toBeNull()
  })

  it('clears the machine when the action changes', async () => {
    renderPage([machineTask()])
    fireEvent.click(screen.getByRole('button', { name: 'Morning start' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: /Machine/ })).toHaveValue('Build machine'))
    choose(dialog, 'Action', 'Shut down virtual machine')
    const field = within(dialog).getByRole('combobox', { name: /Machine/ })
    expect(field).toHaveValue('')
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    choose(dialog, 'Action', 'Prune images')
    expect(within(dialog).queryByRole('combobox', { name: /Machine/ })).toBeNull()
  })

  it('names the machine in Polish', async () => {
    renderPage([machineTask({ payload: { hostId: 'local', uuid: 'a0000000-0000-4000-8000-0000000000ff' } })], 'pl')
    expect(await screen.findByText('Nie znaleziono maszyny')).toBeVisible()
  })
})
