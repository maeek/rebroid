// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast, toastFailure } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { forceOffVirtualMachine } from '@/lib/http/force-off-virtual-machine'
import {
  adoptVirtualMachineAction,
  assignVirtualMachineOwnerAction,
  releaseVirtualMachineAction
} from '@/server/orchestrator/virtual-machines/actions/adoption-actions'
import {
  shutdownVirtualMachineAction,
  shutdownVirtualMachinesAction,
  startVirtualMachineAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionError, ActionResultError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { filterRawMachines, noRawMachineFilters, unownedFilter } from './raw-machine-model'
import { RawMachinesPageClient } from './raw-machines-page-client'
import { previewAccounts, previewList } from './raw-machines-preview'
import type { AdoptVirtualMachineResult } from '@/server/orchestrator/virtual-machines/actions/adoption-actions'
import type { VirtualMachineAnnotation } from '@/shared/contracts/virtual-machines'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn(),
  toastFailure: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/virtual-machines/machines',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/adoption-actions', () => ({
  adoptVirtualMachineAction: vi.fn(),
  assignVirtualMachineOwnerAction: vi.fn(),
  releaseVirtualMachineAction: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: vi.fn(),
  startVirtualMachinesAction: vi.fn(),
  resumeVirtualMachineAction: vi.fn(),
  shutdownVirtualMachineAction: vi.fn(),
  shutdownVirtualMachinesAction: vi.fn(),
  pauseVirtualMachineAction: vi.fn(),
  rebootVirtualMachineAction: vi.fn(),
  resetVirtualMachineAction: vi.fn(),
  setVirtualMachineAutostartAction: vi.fn(),
  updateVirtualMachineDetailsAction: vi.fn(),
  setUpVirtualMachineConsoleAction: vi.fn(),
  takeVirtualMachineClipboardAction: vi.fn(),
  setVirtualMachineKeyboardLayoutAction: vi.fn()
}))

const [build, windows, bsd, , broken, database] = previewList.machines

const renderPage = () =>
  render(
    <RawMachinesPageClient
      source={{ value: { ok: true, data: previewList } }}
      accounts={{ value: previewAccounts }}
    />,
    { wrapper: QueryClientWrapper }
  )

const row = (name: string) =>
  screen.getAllByRole('row').find(element => within(element).queryByText(name, { exact: true }))!

const openMenu = async (name: string, item: string) => {
  fireEvent.contextMenu(row(name))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

const choose = (dialog: HTMLElement, name: string | RegExp, option: string | RegExp) => {
  fireEvent.click(within(dialog).getByRole('combobox', { name }))
  const item = screen.getByRole('option', { name: option })
  fireEvent.pointerDown(item, { pointerType: 'mouse' })
  fireEvent.click(item)
}

const annotation = (patch: Partial<VirtualMachineAnnotation>): VirtualMachineAnnotation => ({
  hostId: bsd.hostId,
  uuid: bsd.uuid,
  ownerUserId: null,
  tags: [],
  note: '',
  displayName: null,
  icon: null,
  ...patch
})

describe('raw machines list', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists every machine on every host, owned or not', () => {
    renderPage()
    expect(screen.getAllByRole('row')).toHaveLength(previewList.machines.length + 1)
    expect(within(row('legacy-bsd')).getAllByText('--').length).toBeGreaterThan(0)
    expect(within(row('build-ubuntu')).getByText('Ada Lovelace')).toBeVisible()
    expect(within(row('db-debian')).getByText('lab-2')).toBeVisible()
    expect(within(row('build-ubuntu')).getByText('Build server')).toBeVisible()
  })

  it('marks a machine whose definition could not be read', () => {
    renderPage()
    const marker = within(row('broken-xml')).getByRole('img', {
      name: "This machine's definition could not be read completely."
    })
    expect(marker).toHaveAttribute(
      'data-grid-hint',
      'Definition not fully read: The machine definition could not be parsed.'
    )
    expect(within(row('scratch')).queryByRole('img', { name: /definition could not be read/ })).toBeNull()
  })

  it('says when a host is unreachable and its states are from earlier', () => {
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Agent lab-2 is unreachable. States are from 13:40.')
    expect(within(row('db-debian')).getByText(/stale/i)).toBeVisible()
  })

  it('filters to unowned machines', () => {
    const unowned = filterRawMachines(previewList.machines, { ...noRawMachineFilters, owner: unownedFilter })
    expect(unowned.map(machine => machine.name)).toEqual(['legacy-bsd', 'scratch', 'broken-xml'])
    expect(filterRawMachines(previewList.machines, { ...noRawMachineFilters, owner: 'ada' })).toHaveLength(2)
    expect(filterRawMachines(previewList.machines, { ...noRawMachineFilters, host: 'lab-2', tag: 'db' })).toEqual([
      database
    ])
  })

  it('narrows the grid with the Unowned owner filter', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
    const sheet = screen.getByRole('dialog')
    choose(sheet, 'Owner', 'Unowned')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByText('build-ubuntu')).toBeNull())
    expect(screen.getByText('legacy-bsd')).toBeVisible()
    expect(screen.getAllByRole('row')).toHaveLength(4)
    expect(window.location.search).toBe('?owner=unowned')
  })

  it('sorts by owner with unowned machines first, an unknown account by its id, and equal rows by UUID', () => {
    const machines = previewList.machines.map(machine =>
      machine.uuid === bsd.uuid ? { ...machine, ownerUserId: 'deleted-account' } : machine
    )
    render(
      <RawMachinesPageClient
        source={{ value: { ok: true, data: { ...previewList, machines } } }}
        accounts={{ value: previewAccounts }}
      />,
      { wrapper: QueryClientWrapper }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Owner' }))
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map(element => machines.find(machine => element.textContent?.includes(machine.name))?.name)
    expect(names).toEqual(['scratch', 'broken-xml', 'build-ubuntu', 'db-debian', 'legacy-bsd', 'win11-test'])
  })

  it('offers Adopt and the machine page, and no Release, for an unowned machine', async () => {
    renderPage()
    fireEvent.contextMenu(row('legacy-bsd'))
    expect(await screen.findByRole('menuitem', { name: 'Adopt' })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: 'Release' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Change owner' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Open machine page' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/machines\/vm\//)
    )
  })

  it('offers Change owner and Release, and no Adopt, for an owned machine', async () => {
    renderPage()
    fireEvent.contextMenu(row('build-ubuntu'))
    expect(await screen.findByRole('menuitem', { name: 'Change owner' })).toBeVisible()
    expect(screen.getByRole('menuitem', { name: 'Release' })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: 'Adopt' })).toBeNull()
    const items = screen.getAllByRole('menuitem')
    expect(items.at(-1)).toHaveAccessibleName(/^Delete/)
    expect(items.at(-1)).toHaveAttribute('data-variant', 'danger')
    expect(screen.getByRole('menuitem', { name: 'Open machine page' })).toHaveAttribute(
      'href',
      `/machines/vm/local/${build.uuid}`
    )
  })
})

describe('adopting a machine', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sets the owner, name, icon and color, and the row shows the new owner', async () => {
    vi.mocked(adoptVirtualMachineAction).mockResolvedValue(
      actionOk<AdoptVirtualMachineResult>({
        details: 'saved',
        annotation: annotation({ ownerUserId: 'grace', displayName: 'Old BSD', icon: 'freebsd' })
      })
    )
    renderPage()
    await openMenu('legacy-bsd', 'Adopt')

    const dialog = await screen.findByRole('dialog', { name: 'Adopt legacy-bsd' })
    expect(within(dialog).getByRole('textbox', { name: /Display name/ })).toHaveValue('legacy-bsd')
    expect(within(dialog).getByRole('button', { name: 'Adopt' })).toBeDisabled()
    expect(within(dialog).queryByRole('option', { name: /Linus/ })).toBeNull()

    choose(dialog, /Owner/, 'Grace Hopper (grace)')
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Display name/ }), { target: { value: ' Old BSD ' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: 'FreeBSD' }))
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Orange' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adopt' }))

    await waitFor(() =>
      expect(adoptVirtualMachineAction).toHaveBeenCalledWith({
        hostId: 'local',
        uuid: bsd.uuid,
        ownerUserId: 'grace',
        displayName: 'Old BSD',
        icon: 'freebsd',
        color: 'orange'
      })
    )
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Old BSD adopted',
        description: "It now appears in Grace Hopper's Machines.",
        variant: 'success'
      })
    )
    await waitFor(() => expect(within(row('legacy-bsd')).getByText('Grace Hopper')).toBeVisible())
    expect(within(row('legacy-bsd')).getByText('Old BSD')).toBeVisible()
  })

  it('stores no display name when it was left as the libvirt name', async () => {
    vi.mocked(adoptVirtualMachineAction).mockResolvedValue(
      actionOk<AdoptVirtualMachineResult>({ details: 'saved', annotation: annotation({ ownerUserId: 'ada' }) })
    )
    renderPage()
    await openMenu('legacy-bsd', 'Adopt')
    const dialog = await screen.findByRole('dialog', { name: 'Adopt legacy-bsd' })
    choose(dialog, /Owner/, 'Ada Lovelace (ada)')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adopt' }))
    await waitFor(() =>
      expect(adoptVirtualMachineAction).toHaveBeenCalledWith({
        hostId: 'local',
        uuid: bsd.uuid,
        ownerUserId: 'ada',
        displayName: null,
        icon: null,
        color: null
      })
    )
  })

  it('says the machine is owned under its libvirt name when saving the name and icon failed', async () => {
    vi.mocked(adoptVirtualMachineAction).mockResolvedValue(
      actionOk<AdoptVirtualMachineResult>({
        details: 'failed',
        annotation: annotation({ ownerUserId: 'ada' }),
        detailsError: {
          message: 'Host went away.',
          code: 'upstream_unavailable',
          requestId: 'req-1'
        }
      })
    )
    renderPage()
    await openMenu('legacy-bsd', 'Adopt')
    const dialog = await screen.findByRole('dialog', { name: 'Adopt legacy-bsd' })
    choose(dialog, /Owner/, 'Ada Lovelace (ada)')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adopt' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'legacy-bsd adopted without its name and icon',
          description: expect.stringContaining('It is owned by Ada Lovelace under its libvirt name.'),
          variant: 'warning'
        })
      )
    )
    expect(within(row('legacy-bsd')).getByText('Ada Lovelace')).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Adopt legacy-bsd' })).toBeNull())
  })

  it('keeps the dialog open and reports the failure when the owner cannot be set', async () => {
    vi.mocked(adoptVirtualMachineAction).mockResolvedValue(
      actionError({ message: 'Not found.', code: 'not_found', status: 404 })
    )
    renderPage()
    await openMenu('legacy-bsd', 'Adopt')
    const dialog = await screen.findByRole('dialog', { name: 'Adopt legacy-bsd' })
    choose(dialog, /Owner/, 'Ada Lovelace (ada)')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Adopt' }))

    await waitFor(() =>
      expect(toastFailure).toHaveBeenCalledWith(
        expect.anything(),
        'Could not adopt the machine',
        expect.objectContaining({ failure: expect.objectContaining({ code: 'not_found' }) }),
        undefined
      )
    )
    expect(screen.getByRole('dialog', { name: 'Adopt legacy-bsd' })).toBeVisible()
  })
})

describe('transferring and releasing a machine', () => {
  beforeEach(() => vi.clearAllMocks())

  it('moves a machine to another owner', async () => {
    vi.mocked(assignVirtualMachineOwnerAction).mockResolvedValue(
      actionOk(annotation({ hostId: windows.hostId, uuid: windows.uuid, ownerUserId: 'ada' }))
    )
    renderPage()
    await openMenu('win11-test', 'Change owner')
    const dialog = await screen.findByRole('dialog', { name: 'Change owner of win11-test' })
    expect(within(dialog).queryByRole('textbox', { name: /Display name/ })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Change owner' })).toBeDisabled()

    choose(dialog, /Owner/, 'Ada Lovelace (ada)')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change owner' }))

    await waitFor(() =>
      expect(assignVirtualMachineOwnerAction).toHaveBeenCalledWith({
        hostId: 'local',
        uuid: windows.uuid,
        ownerUserId: 'ada'
      })
    )
    await waitFor(() => expect(within(row('win11-test')).getByText('Ada Lovelace')).toBeVisible())
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Owner of win11-test changed', variant: 'success' })
    )
  })

  it('releases a machine after confirming, and it becomes unowned', async () => {
    vi.mocked(releaseVirtualMachineAction).mockResolvedValue(
      actionOk(annotation({ hostId: build.hostId, uuid: build.uuid, ownerUserId: null, displayName: 'Build server' }))
    )
    renderPage()
    await openMenu('build-ubuntu', 'Release')
    const dialog = await screen.findByRole('dialog', { name: 'Release Build server?' })
    expect(dialog).toHaveTextContent("will no longer appear in Ada Lovelace's machine list")
    expect(releaseVirtualMachineAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Release' }))

    await waitFor(() => expect(releaseVirtualMachineAction).toHaveBeenCalledWith({ hostId: 'local', uuid: build.uuid }))
    await waitFor(() => expect(within(row('build-ubuntu')).getAllByText('--').length).toBeGreaterThan(0))
    expect(within(row('build-ubuntu')).getByText('Build server')).toBeVisible()
  })
})

describe('lifecycle from the list', () => {
  beforeEach(() => vi.clearAllMocks())

  it('starts a stopped machine from its row', async () => {
    vi.mocked(startVirtualMachineAction).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...broken, state: 'running' as const } })
    )
    renderPage()
    fireEvent.click(within(row('legacy-bsd')).getByRole('button', { name: 'Start legacy-bsd' }))
    await waitFor(() => expect(startVirtualMachineAction).toHaveBeenCalledWith({ hostId: 'local', uuid: bsd.uuid }))
  })

  it('opens the row menu on a stale host with the actions disabled and the reason shown', async () => {
    renderPage()
    fireEvent.contextMenu(row('db-debian'))
    expect(await screen.findByText(/agent is not connected/i)).toBeVisible()
    expect(screen.getByRole('menuitem', { name: 'Shut down' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('menuitem', { name: 'Open machine page' })).toBeVisible()
  })

  it('keeps the actions of a machine in an unknown state in the menu, disabled, with the reason and the console', async () => {
    const machines = previewList.machines.map(machine =>
      machine.uuid === bsd.uuid ? { ...machine, state: 'unknown' as const } : machine
    )
    render(
      <RawMachinesPageClient
        source={{ value: { ok: true, data: { ...previewList, machines } } }}
        accounts={{ value: previewAccounts }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(within(row('legacy-bsd')).getByRole('button', { name: 'Start legacy-bsd' })).toBeDisabled()
    fireEvent.contextMenu(row('legacy-bsd'))
    await screen.findByRole('menuitem', { name: 'Adopt' })
    const items = screen.getAllByRole('menuitem')
    expect(items.map(item => item.textContent)).toEqual([
      'Open machine page',
      'Open console',
      'The state of this machine is not known, so actions are unavailable.',
      'Start',
      'Shut down',
      'Force off',
      'Edit',
      'Adopt',
      'Export definition',
      'Delete'
    ])
    expect(items.filter(item => item.getAttribute('aria-disabled') === 'true')).toEqual(items.slice(2, 6))
  })

  it('asks before shutting a machine down from its row', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...build, state: 'running' as const } })
    )
    renderPage()
    fireEvent.click(within(row('build-ubuntu')).getByRole('button', { name: 'Shut down build-ubuntu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Shut down Build server?' })
    expect(shutdownVirtualMachineAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shut down' }))
    await waitFor(() =>
      expect(shutdownVirtualMachineAction).toHaveBeenCalledWith({ hostId: 'local', uuid: build.uuid })
    )
  })

  it('shuts selected machines down in one request after confirming, and keeps the failed one selected', async () => {
    vi.mocked(shutdownVirtualMachinesAction).mockImplementation(async targets =>
      actionOk(
        targets.map(({ uuid }) =>
          uuid === build.uuid
            ? actionOk({ host: previewList.hosts[0], machine: build })
            : actionError({ message: 'The guest did not answer.', code: 'conflict' })
        )
      )
    )
    const running = { ...bsd, state: 'running' as const }
    const list = {
      ...previewList,
      machines: previewList.machines.map(machine => (machine.uuid === bsd.uuid ? running : machine))
    }
    render(
      <RawMachinesPageClient
        source={{ value: { ok: true, data: list } }}
        accounts={{ value: previewAccounts }}
      />,
      { wrapper: QueryClientWrapper }
    )
    const checkbox = (name: string) => within(row(name)).getByRole('checkbox', { name: 'Select row' })
    fireEvent.click(checkbox('build-ubuntu'))
    fireEvent.click(checkbox('legacy-bsd'))
    fireEvent.click(await screen.findByRole('button', { name: 'Shut down (2)' }))
    const dialog = await screen.findByRole('dialog')
    expect(shutdownVirtualMachinesAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shut down' }))
    await waitFor(() => expect(checkbox('build-ubuntu')).not.toBeChecked())
    expect(checkbox('legacy-bsd')).toBeChecked()
    expect(shutdownVirtualMachinesAction).toHaveBeenCalledTimes(1)
    expect(shutdownVirtualMachineAction).not.toHaveBeenCalled()
    expect(toastFailure).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Some machines could not be shut down', variant: 'danger' })
    )
  })

  it('asks before forcing a machine off', async () => {
    vi.mocked(forceOffVirtualMachine).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...build, state: 'shutoff' as const } })
    )
    renderPage()
    await openMenu('build-ubuntu', 'Force off')
    const dialog = await screen.findByRole('dialog', { name: 'Force off Build server?' })
    expect(forceOffVirtualMachine).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Force off' }))
    await waitFor(() => expect(forceOffVirtualMachine).toHaveBeenCalledWith('local', build.uuid))
  })

  it('offers only Force off while another action on the machine hangs', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockReturnValue(new Promise(() => undefined))
    vi.mocked(forceOffVirtualMachine).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...build, state: 'shutoff' as const } })
    )
    renderPage()
    fireEvent.click(within(row('build-ubuntu')).getByRole('button', { name: 'Shut down build-ubuntu' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Shut down' }))
    await waitFor(() => expect(shutdownVirtualMachineAction).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.contextMenu(row('build-ubuntu'))
    expect(await screen.findByRole('menuitem', { name: 'Reboot' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Force off' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Force off' }))
    await waitFor(() => expect(forceOffVirtualMachine).toHaveBeenCalledWith('local', build.uuid))
  })
})

describe('deleting a machine from the list', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks for no force off once the machine was turned off in the dialog', async () => {
    const off = { ...build, state: 'shutoff' as const }
    let reads = 0
    vi.mocked(getBff).mockImplementation(async path => {
      if (!String(path).endsWith('/removal'))
        return { ...previewList, machines: previewList.machines.map(item => (item.uuid === build.uuid ? off : item)) }
      reads += 1
      if (reads > 1) return { disks: [] }
      throw new ActionResultError({
        message: 'Refused.',
        messageKey: 'errors.orchestrator.host_busy',
        code: 'upstream_unavailable',
        requestId: 'request'
      })
    })
    vi.mocked(forceOffVirtualMachine).mockResolvedValue(actionOk({ host: previewList.hosts[0], machine: off }))
    renderPage()
    fireEvent.contextMenu(row('build-ubuntu'))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Delete/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('checkbox', { name: /Turn it off first/ })).toBeVisible()

    fireEvent.click(await within(dialog).findByRole('button', { name: 'Force off' }))

    await waitFor(() => expect(within(dialog).queryByRole('checkbox', { name: /Turn it off first/ })).toBeNull())
    expect(within(dialog).getByRole('button', { name: /^Delete/ })).toBeEnabled()
  })
})

describe('raw machines page states', () => {
  it('shows the load failure instead of an empty list', () => {
    render(
      <RawMachinesPageClient source={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'req-9' } } }} />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText('Could not load the machines')).toBeVisible()
  })

  it('shows a skeleton grid while loading', () => {
    render(<RawMachinesPageClient />, { wrapper: QueryClientWrapper })
    expect(screen.queryByText('Could not load the machines')).toBeNull()
  })

  it('confirms a refresh that found nothing new, and not one that failed', async () => {
    vi.mocked(getBff).mockImplementation(async () => structuredClone(previewList))
    renderPage()
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    fireEvent.click(refresh)
    expect(refresh).toHaveAttribute('aria-busy', 'true')
    expect(await screen.findByText('Updated')).toBeInTheDocument()

    vi.mocked(getBff).mockRejectedValue(new Error('offline'))
    fireEvent.click(refresh)
    await waitFor(() => expect(refresh).toBeEnabled())
    expect(screen.queryByText('Updated')).toBeNull()
  })

  it('speaks Polish', () => {
    renderWithLocale(
      <RawMachinesPageClient
        source={{ value: { ok: true, data: previewList } }}
        accounts={{ value: previewAccounts }}
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('heading', { name: 'Maszyny' })).toBeVisible()
    expect(within(row('legacy-bsd')).getAllByText('--').length).toBeGreaterThan(0)
  })
})
