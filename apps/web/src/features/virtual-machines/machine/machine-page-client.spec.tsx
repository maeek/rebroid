// @vitest-environment jsdom

import { useEffect, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { forceOffVirtualMachine } from '@/lib/http/force-off-virtual-machine'
import {
  setVirtualMachineAutostartAction,
  setVirtualMachineKeyboardLayoutAction,
  setUpVirtualMachineConsoleAction,
  takeVirtualMachineClipboardAction,
  shutdownVirtualMachineAction,
  updateVirtualMachineDetailsAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionOk } from '@/shared/actions/action-result'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { previewAccounts, previewDetail, previewList } from '../admin/raw-machines-preview'
import {
  MachineDefinitionReads,
  MachineFrame,
  MachinePageClient,
  MachineRouteSection,
  type MachinePageProps
} from './machine-page-client'
import { machineViewsFor } from './machine-views'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn(),
  toastFailure: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/machines/vm/local/x'),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/shared/model/recent-apps/recent-apps', async importOriginal => ({
  ...(await importOriginal<typeof import('@/shared/model/recent-apps/recent-apps')>()),
  rememberRecentApp: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/adoption-actions', () => ({
  adoptVirtualMachineAction: vi.fn(),
  assignVirtualMachineOwnerAction: vi.fn(),
  releaseVirtualMachineAction: vi.fn()
}))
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
// The player has its own specs; here it only has to be on the page.
const consoleMounted = vi.hoisted(() => vi.fn())
vi.mock('../console/vm-console', () => ({
  VmConsole: ({ fullPageHref, workflowsHref }: { fullPageHref?: string; workflowsHref?: string }) => {
    useEffect(() => consoleMounted(), [])
    return (
      <div
        data-testid='console'
        data-full-page={fullPageHref}
        data-workflows={workflowsHref}
      />
    )
  }
}))

vi.mock('../console/connections-section', () => ({ ConnectionsSection: () => <div data-testid='connections' /> }))

const { hostId, uuid } = previewDetail.machine

const admin = virtualMachineAbilities({}, true)
const viewerOnly = virtualMachineAbilities({ 'virtual-machines:view': true }, false)
const backendReader = virtualMachineAbilities(
  { 'virtual-machines:view': true, 'virtual-machines:view-backend-details': true },
  false
)

const renderPage = (props: Partial<MachinePageProps> & { abilities?: VirtualMachineAbilities } = {}) => {
  const abilities = props.abilities ?? admin
  return render(
    <MachinePageClient
      detail={previewDetail}
      abilities={abilities}
      views={machineViewsFor(abilities, abilities === admin, false)}
      view='overview'
      isAdmin={abilities === admin}
      viewerUserId='ada'
      accounts={previewAccounts}
      {...props}
    />,
    { wrapper: QueryClientWrapper }
  )
}

const withState = (state: VirtualMachineDetailRead['machine']['state']): VirtualMachineDetailRead => ({
  ...previewDetail,
  machine: { ...previewDetail.machine, state, stateReason: state === 'shutoff' ? 'shutdown' : 'booted' }
})

// On a phone the console waits until its pane is opened.
beforeEach(() => stubViewport('desktop'))
afterEach(() => vi.unstubAllGlobals())

describe('machine views by ability', () => {
  it('lists every section for an administrator', () => {
    expect(machineViewsFor(admin, true, true)).toEqual([
      'overview',
      'files',
      'hardware',
      'health',
      'snapshots',
      'workflows',
      'recovery',
      'console',
      'activity',
      'xml'
    ])
  })

  it('lists only the overview for an account that may only view', () => {
    expect(machineViewsFor(viewerOnly, false, false)).toEqual(['overview'])
  })

  it('adds Workflows for an account that may run them', () => {
    expect(machineViewsFor(viewerOnly, false, true)).toEqual(['overview', 'workflows'])
  })

  it('adds the sections each permission opens', () => {
    const abilities = virtualMachineAbilities(
      {
        'virtual-machines:view': true,
        'virtual-machines:open-console': true,
        'virtual-machines:view-backend-details': true,
        'virtual-machines:change-autostart': true
      },
      false
    )
    expect(machineViewsFor(abilities, false, false)).toEqual([
      'overview',
      'hardware',
      'health',
      'recovery',
      'console',
      'xml'
    ])
  })
})

describe('machine page frame', () => {
  beforeEach(() => vi.clearAllMocks())

  it('puts the console in the page with the full page link, and no placement toggle', () => {
    renderPage()
    expect(screen.getByTestId('console')).toHaveAttribute('data-full-page', `/viewer/vm/${hostId}/${uuid}`)
    expect(screen.queryByRole('radio', { name: /side/i })).toBeNull()
    // The phone breadcrumb and the page heading each carry the name; CSS shows one of them.
    expect(screen.getAllByRole('heading', { level: 1, name: 'Build server' })).toHaveLength(2)
    expect(screen.getAllByText('Running').length).toBeGreaterThan(0)
  })

  it('tells the console where the runs are, for the owner who has the Workflows tab', () => {
    const workflowsOf = (ownerUserId: string, workflows: boolean) => {
      const { unmount } = renderPage({
        detail: { ...previewDetail, machine: { ...previewDetail.machine, ownerUserId } },
        views: machineViewsFor(admin, true, workflows)
      })
      // An administrator opens the console of someone else's machine by hand.
      const open = screen.queryAllByRole('button', { name: 'Open console' })[0]
      if (open) fireEvent.click(open)
      const href = screen.getByTestId('console').getAttribute('data-workflows')
      unmount()
      return href
    }
    expect(workflowsOf('ada', true)).toBe(`/machines/vm/${hostId}/${uuid}/workflows`)
    expect(workflowsOf('ada', false)).toBeNull()
    expect(workflowsOf('grace', true)).toBeNull()
  })

  it('links the agent from the heading and the overview, for an account that may open it', () => {
    const agentLinks = () =>
      screen.queryAllByRole('link').filter(link => link.getAttribute('href') === `/admin/hosts/${hostId}`)
    const { unmount } = renderPage()
    expect(agentLinks()).toHaveLength(0)
    unmount()
    render(
      <HostColorsProvider
        colors={{}}
        openable={[hostId]}
      >
        <MachinePageClient
          detail={previewDetail}
          abilities={admin}
          views={machineViewsFor(admin, true, false)}
          view='overview'
          isAdmin
          viewerUserId='ada'
          accounts={previewAccounts}
        />
      </HostColorsProvider>,
      { wrapper: QueryClientWrapper }
    )
    expect(agentLinks()).toHaveLength(2)
  })

  it('links each section from the tabs, in order', () => {
    renderPage()
    const tabs = screen.getByRole('navigation', { name: 'Machine sections' })
    const links = within(tabs).getAllByRole('link')
    expect(links.map(link => link.textContent)).toEqual([
      'Overview',
      'Files',
      'Hardware',
      'Health',
      'Snapshots',
      'Recovery',
      'Console',
      'Activity'
    ])
    expect(links[0]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}`)
    expect(links[1]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/files`)
    expect(links[2]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/hardware`)
    expect(links[3]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/health`)
    expect(links[4]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/snapshots`)
    expect(links[5]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/recovery`)
    expect(links[6]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/console`)
    expect(links[7]).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/activity`)
  })

  it('follows the address and keeps the console mounted while the section changes', () => {
    consoleMounted.mockClear()
    const frame = () => (
      <MachineFrame
        detail={previewDetail}
        abilities={admin}
        views={machineViewsFor(admin, true, false)}
        isAdmin
        viewerUserId='ada'
      >
        section
      </MachineFrame>
    )
    vi.mocked(usePathname).mockReturnValue(`/machines/vm/${hostId}/${uuid}`)
    const { rerender } = render(frame(), { wrapper: QueryClientWrapper })
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')

    vi.mocked(usePathname).mockReturnValue(`/machines/vm/${hostId}/${uuid}/health`)
    rerender(frame())
    expect(screen.getByRole('link', { name: 'Health' })).toHaveAttribute('aria-current', 'page')
    expect(consoleMounted).toHaveBeenCalledOnce()
  })

  it('draws the section that the address names, and adds what the page reads of the definition', async () => {
    let answer: (xml: RawMachineXml) => void = () => {}
    const xml = { pending: new Promise<RawMachineXml>(resolve => (answer = resolve)) }
    const views = machineViewsFor(admin, true, false)
    const at = (section: string, page: ReactNode = null) => {
      vi.mocked(usePathname).mockReturnValue(`/machines/vm/${hostId}/${uuid}${section}`)
      return (
        <MachineFrame
          detail={previewDetail}
          abilities={admin}
          views={views}
          viewerUserId='ada'
          isAdmin
        >
          <MachineRouteSection views={views}>{page}</MachineRouteSection>
        </MachineFrame>
      )
    }
    const { rerender } = render(at(''), { wrapper: QueryClientWrapper })
    expect(screen.getByRole('region', { name: 'Overview' })).toBeVisible()

    rerender(at('/recovery'))
    expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Domain definition' })).toBeVisible()
    rerender(at('/recovery', <MachineDefinitionReads xml={xml} />))
    expect(screen.queryByRole('link', { name: 'Download XML' })).toBeNull()
    await act(async () => answer({ xml: { host: previewDetail.host, xml: '<domain/>' } }))
    expect(screen.getByRole('link', { name: 'Download XML' })).toBeVisible()

    // Workflows are off, so nothing stands under the tabs until the page says that it does not exist.
    rerender(at('/workflows'))
    expect(screen.queryByRole('region', { name: 'Domain definition' })).toBeNull()
  })

  // CSS shows one of the two messages: the pane is hidden on desktop, the notice on phones.
  const consolePane = () => screen.getByRole('complementary', { name: 'Console' })
  const noticeOutsidePane = (title: string) =>
    screen.getAllByText(title).filter(element => !consolePane().contains(element))

  it('keeps the console on top of the page while there is one', () => {
    renderPage()
    expect(within(consolePane()).getByTestId('console')).toBeVisible()
    expect(consolePane()).not.toHaveClass('lg:hidden')
  })

  it('says under the tabs that the account may not open the console', () => {
    renderPage({ abilities: viewerOnly })
    expect(screen.queryByTestId('console')).toBeNull()
    expect(consolePane()).toHaveClass('lg:hidden')
    expect(noticeOutsidePane('No console access')).toHaveLength(1)
  })

  it('offers the console of someone else’s machine under the tabs, then puts it on top', () => {
    renderPage({ viewerUserId: 'grace' })
    expect(screen.queryByTestId('console')).toBeNull()
    expect(consolePane()).toHaveClass('lg:hidden')
    expect(noticeOutsidePane('Console closed')).toHaveLength(1)

    const open = screen.getAllByRole('button', { name: 'Open console' }).find(button => !consolePane().contains(button))
    fireEvent.click(open!)
    expect(within(consolePane()).getByTestId('console')).toBeVisible()
    expect(consolePane()).not.toHaveClass('lg:hidden')
    expect(screen.queryByText('Console closed')).toBeNull()
  })

  it('leaves the offer off the sections that have nothing to do with the console', () => {
    renderPage({ viewerUserId: 'grace', view: 'activity' })
    expect(noticeOutsidePane('Console closed')).toHaveLength(0)
  })

  it('starts the page of someone else’s stopped machine with its heading', () => {
    renderPage({ viewerUserId: 'grace', detail: withState('shutoff') })
    expect(consolePane()).toHaveClass('lg:hidden')
    expect(noticeOutsidePane('The virtual machine is stopped.')).toHaveLength(0)
    expect(screen.getAllByRole('button', { name: 'Start' }).some(button => !consolePane().contains(button))).toBe(true)
  })

  it('starts the page of a stopped machine with its heading, and opens the console once it runs', () => {
    const { rerender } = renderPage({ detail: withState('shutoff') })
    expect(consolePane()).toHaveClass('lg:hidden')
    expect(screen.queryByTestId('console')).toBeNull()
    rerender(
      <MachinePageClient
        detail={withState('running')}
        abilities={admin}
        views={machineViewsFor(admin, true, false)}
        view='overview'
        isAdmin
        viewerUserId='ada'
        accounts={previewAccounts}
      />
    )
    expect(screen.getByTestId('console')).toBeInTheDocument()
    expect(consolePane()).not.toHaveClass('lg:hidden')
  })

  it('shows the host notice when the host stopped answering', () => {
    renderPage({ detail: { ...previewDetail, host: { ...previewList.hosts[1], hostId } } })
    expect(screen.getByText(/States are from/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Shut down' })).toBeNull()
  })
})

describe('actions of the machine', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shuts down a running machine and shows Shutting down until it stops', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockResolvedValue(
      actionOk({ host: previewDetail.host, machine: previewDetail.machine })
    )
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Shut down' }))
    const dialog = await screen.findByRole('dialog')
    expect(shutdownVirtualMachineAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shut down' }))
    await waitFor(() => expect(shutdownVirtualMachineAction).toHaveBeenCalledWith({ hostId, uuid }))
    await waitFor(() => expect(screen.getAllByText('Shutting down').length).toBeGreaterThan(0))
  })

  it('offers Start directly for a stopped machine', () => {
    renderPage({ detail: withState('shutoff') })
    const [action, inPane] = screen.getAllByRole('button', { name: 'Start' })
    expect(action).toBeVisible()
    // The console's pane, which only phones show for a stopped machine, has one of its own.
    expect(screen.getByRole('complementary', { name: 'Console' })).toContainElement(inPane)
    expect(screen.queryByRole('button', { name: 'Shut down' })).toBeNull()
  })

  it('keeps deleting apart from the other actions, last and in red', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map(item => item.textContent)).not.toContain('Shut down')
    expect(items.at(-1)).toHaveTextContent(/^Delete$/)
    expect(items.at(-1)).toHaveAttribute('data-variant', 'danger')
    const lastLine = screen.getAllByRole('separator').at(-1)!
    expect(lastLine.compareDocumentPosition(items.at(-1)!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(lastLine.compareDocumentPosition(items.at(-2)!)).toBe(Node.DOCUMENT_POSITION_PRECEDING)
  })

  it('asks before forcing off, and runs it after confirming', async () => {
    vi.mocked(forceOffVirtualMachine).mockResolvedValue(
      actionOk({ host: previewDetail.host, machine: withState('shutoff').machine })
    )
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Force off' }))
    expect(forceOffVirtualMachine).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Unsaved work will be lost.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Force off' }))
    await waitFor(() => expect(forceOffVirtualMachine).toHaveBeenCalledWith(hostId, uuid))
  })

  it('forces off while a shutdown request still hangs', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockReturnValue(new Promise(() => undefined))
    vi.mocked(forceOffVirtualMachine).mockResolvedValue(
      actionOk({ host: previewDetail.host, machine: withState('shutoff').machine })
    )
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Shut down' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Shut down' }))
    await waitFor(() => expect(shutdownVirtualMachineAction).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Force off' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Force off' }))
    await waitFor(() => expect(forceOffVirtualMachine).toHaveBeenCalledWith(hostId, uuid))
  })

  it('shows no power controls without any power permission', () => {
    renderPage({ abilities: viewerOnly })
    expect(screen.queryByRole('button', { name: 'Shut down' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
  })
})

describe('Overview tab', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows state, sizing, firmware, host, owner, tags and note for an administrator', () => {
    renderPage()
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(within(overview).getByText('8 GiB')).toBeVisible()
    expect(within(overview).getByText('UEFI')).toBeVisible()
    expect(within(overview).getByText('Local')).toBeVisible()
    expect(within(overview).getByText('Ada Lovelace')).toBeVisible()
    expect(within(overview).getByText('ci')).toBeVisible()
    expect(within(overview).getByText('Nightly builds run here.')).toBeVisible()
    expect(within(overview).getByRole('button', { name: 'Edit' })).toBeVisible()
    expect(within(overview).getByRole('button', { name: 'Change owner' })).toBeVisible()
  })

  it('omits the redundant console link when the console is docked', () => {
    renderPage()
    expect(screen.queryByRole('link', { name: 'Open console' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Capabilities' })).toBeNull()
  })

  it('hides the owner row, Edit and Change owner with the minimal abilities', () => {
    renderPage({ abilities: viewerOnly, accounts: [], isAdmin: false })
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(within(overview).queryByText('Owner')).toBeNull()
    expect(within(overview).queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(within(overview).queryByRole('button', { name: 'Change owner' })).toBeNull()
    expect(within(overview).getByText('Nightly builds run here.')).toBeVisible()
  })
})

describe('edit dialog', () => {
  beforeEach(() => vi.clearAllMocks())

  const open = async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    return screen.findByRole('dialog', { name: 'Edit machine' })
  }

  it('starts from the stored details with Save off until something changes', async () => {
    const dialog = await open()
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Build server')
    expect(within(dialog).getByRole('radio', { name: 'Ubuntu' })).toBeChecked()
    expect(within(dialog).getByText('ci')).toBeVisible()
    expect(within(dialog).getByRole('textbox', { name: 'Note' })).toHaveValue('Nightly builds run here.')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('saves only what changed and closes', async () => {
    vi.mocked(updateVirtualMachineDetailsAction).mockResolvedValue(
      actionOk({
        hostId,
        uuid,
        ownerUserId: 'ada',
        tags: ['ci', 'linux', 'qa'],
        note: 'Nightly builds run here.',
        displayName: 'Builder',
        icon: 'ubuntu'
      })
    )
    const dialog = await open()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Builder' } })
    const tags = within(dialog).getByPlaceholderText('Add another')
    fireEvent.change(tags, { target: { value: 'qa' } })
    fireEvent.keyDown(tags, { key: 'Enter' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(updateVirtualMachineDetailsAction).toHaveBeenCalledWith({
        hostId,
        uuid,
        details: {
          displayName: 'Builder',
          tags: ['ci', 'linux', 'qa']
        }
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit machine' })).toBeNull())
  })

  it('refuses a note over the limit', async () => {
    const dialog = await open()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Note' }), { target: { value: 'x'.repeat(2001) } })
    expect(within(dialog).getByText('The note can be at most 2000 characters.')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Note' }), { target: { value: 'x'.repeat(2000) } })
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('refuses a name over the limit', async () => {
    const dialog = await open()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'n'.repeat(65) } })
    expect(within(dialog).getByText('The name can be at most 64 characters.')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('refuses a tag over the length limit and a twenty-first tag', async () => {
    const dialog = await open()
    const tags = within(dialog).getByPlaceholderText('Add another')
    fireEvent.change(tags, { target: { value: 't'.repeat(33) } })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A tag can be at most 32 characters.')
    fireEvent.keyDown(tags, { key: 'Enter' })
    expect(within(dialog).queryByRole('button', { name: /^Remove tag t+/ })).toBeNull()
    fireEvent.change(tags, { target: { value: '' } })
    for (let index = 0; index < 19; index++) {
      fireEvent.change(tags, { target: { value: `t${index}` } })
      fireEvent.keyDown(tags, { key: 'Enter' })
    }
    fireEvent.change(tags, { target: { value: 'one-too-many' } })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A machine can have at most 20 tags.')
    fireEvent.keyDown(tags, { key: 'Enter' })
    expect(within(dialog).getAllByRole('button', { name: /^Remove tag/ })).toHaveLength(20)
  })

  it('removes a tag with its button', async () => {
    const dialog = await open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove tag ci' }))
    expect(within(dialog).queryByText('ci')).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled()
  })
})

describe('Console tab', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows readiness, clipboard and the keyboard layout, and changes the layout', async () => {
    vi.mocked(setVirtualMachineKeyboardLayoutAction).mockResolvedValue(actionOk({ keyboardLayout: 'de' }))
    renderPage({ view: 'console' })
    const readiness = screen.getByRole('region', { name: 'Capabilities' })
    expect(within(readiness).getByText('Ready')).toBeVisible()
    expect(within(readiness).getByText('Guest agent connected')).toBeVisible()
    expect(within(readiness).queryByRole('button', { name: 'Set up console' })).toBeNull()
    fireEvent.click(screen.getByRole('combobox', { name: 'Keyboard layout' }))
    const german = await screen.findByRole('option', { name: 'German' })
    fireEvent.pointerDown(german, { pointerType: 'mouse' })
    fireEvent.click(german)
    await waitFor(() =>
      expect(setVirtualMachineKeyboardLayoutAction).toHaveBeenCalledWith({ hostId, uuid, keyboardLayout: 'de' })
    )
  })

  it('lists linked connections only for an account that may use them', () => {
    const view = renderPage({ view: 'console', connections: { use: true, manage: false, typeAddress: false } })
    expect(screen.getByTestId('connections')).toBeInTheDocument()
    view.unmount()
    renderPage({ view: 'console' })
    expect(screen.queryByTestId('connections')).not.toBeInTheDocument()
  })

  it('offers a shutdown, not a reboot, while the console setup waits', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockReturnValue(new Promise(() => undefined))
    renderPage({
      view: 'console',
      detail: {
        ...previewDetail,
        console: { ...previewDetail.console, vnc: { state: 'restart-required', reason: null, hasPassword: null } }
      }
    })
    expect(screen.queryByRole('button', { name: 'Reboot' })).toBeNull()
    // The heading has one of its own.
    fireEvent.click(screen.getAllByRole('button', { name: 'Shut down' }).at(-1)!)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Shut down' }))
    await waitFor(() => expect(shutdownVirtualMachineAction).toHaveBeenCalledWith({ hostId, uuid }))
  })

  it('offers console setup when it is needed, and says when it applies', async () => {
    vi.mocked(setUpVirtualMachineConsoleAction).mockResolvedValue(actionOk({ appliesAt: 'next-start' }))
    renderPage({
      view: 'console',
      detail: {
        ...previewDetail,
        console: { ...previewDetail.console, vnc: { state: 'setup-required', reason: 'no-vnc', hasPassword: null } }
      }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Set up console' }))
    await waitFor(() => expect(setUpVirtualMachineConsoleAction).toHaveBeenCalledWith({ hostId, uuid }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Console setup saved', variant: 'success' }))
    )
  })

  const withClipboard = (reason: 'no-channel' | 'copypaste-off' | 'spice-agent-channel' | 'restart-required') => ({
    ...previewDetail,
    console: { ...previewDetail.console, clipboard: { state: 'unavailable' as const, reason } }
  })

  it.each(['no-channel', 'copypaste-off'] as const)('offers the setup for the clipboard alone (%s)', reason => {
    renderPage({ view: 'console', detail: withClipboard(reason) })
    expect(screen.getByRole('button', { name: 'Set up console' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Use clipboard in Rebroid' })).toBeNull()
  })

  it('takes the clipboard from SPICE after it says what changes', async () => {
    vi.mocked(takeVirtualMachineClipboardAction).mockResolvedValue(actionOk({ appliesAt: 'next-start' }))
    renderPage({ view: 'console', detail: withClipboard('spice-agent-channel') })
    fireEvent.click(screen.getByRole('button', { name: 'Use clipboard in Rebroid' }))
    const dialog = await screen.findByRole('dialog', { name: 'Use the clipboard in Rebroid?' })
    expect(takeVirtualMachineClipboardAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use clipboard in Rebroid' }))
    await waitFor(() => expect(takeVirtualMachineClipboardAction).toHaveBeenCalledWith({ hostId, uuid }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Console setup saved', variant: 'success' }))
    )
  })

  it('offers the shutdown that brings a clipboard that is set up', () => {
    renderPage({ view: 'console', detail: withClipboard('restart-required') })
    const capabilities = screen.getByRole('region', { name: 'Capabilities' })
    expect(within(capabilities).getByRole('button', { name: 'Shut down' })).toBeEnabled()
    expect(within(capabilities).queryByRole('button', { name: 'Set up console' })).toBeNull()
  })

  it('does not speak of a next start for a machine that is off', async () => {
    vi.mocked(setUpVirtualMachineConsoleAction)
      .mockClear()
      .mockResolvedValue(actionOk({ appliesAt: 'next-start' }))
    const off = withState('shutoff')
    renderPage({
      view: 'console',
      detail: {
        ...off,
        console: { ...off.console, vnc: { state: 'setup-required', reason: 'no-vnc', hasPassword: null } }
      }
    })
    const reads = vi.fn(() => Promise.reject(new Error('offline')))
    vi.stubGlobal('fetch', reads)
    fireEvent.click(screen.getByRole('button', { name: 'Set up console' }))
    // The page reads the console again once it took the answer.
    await waitFor(() => expect(reads).toHaveBeenCalledWith(expect.stringMatching(/console/), expect.anything()))
    vi.unstubAllGlobals()
    expect(toast).not.toHaveBeenCalled()
  })

  it('shows readiness without setup or layout controls to an account that may only open the console', () => {
    const abilities = virtualMachineAbilities(
      { 'virtual-machines:view': true, 'virtual-machines:open-console': true },
      false
    )
    renderPage({
      view: 'console',
      abilities,
      detail: {
        ...previewDetail,
        console: { ...previewDetail.console, vnc: { state: 'setup-required', reason: 'no-vnc', hasPassword: null } }
      }
    })
    expect(screen.getByRole('region', { name: 'Capabilities' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Set up console' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Keyboard layout' })).toBeNull()
  })
})

describe('Devices and XML tabs', () => {
  it('keeps the docked console above the hardware workspace without a duplicate action', () => {
    renderPage({ view: 'hardware' })
    expect(screen.getByTestId('console')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open console' })).toBeNull()
  })

  it('offers the editor to an owner who may edit details and see backend details', () => {
    const owner = virtualMachineAbilities(
      {
        'virtual-machines:view': true,
        'virtual-machines:view-backend-details': true,
        'virtual-machines:edit-details': true
      },
      false
    )
    renderPage({ view: 'hardware', abilities: owner })
    // The editor replaces the read-only list while it loads the definition.
    expect(screen.queryByRole('button', { name: 'Copy vda' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Disks' })).toBeNull()
  })

  it('lists disks, interfaces and graphics as one grouped list on the devices tab', () => {
    renderPage({ view: 'hardware', isAdmin: false, abilities: backendReader })
    for (const group of ['Disks', 'Network interfaces', 'Graphics']) {
      expect(screen.getByRole('list', { name: group })).toBeVisible()
    }
    expect(screen.getByText('vda')).toBeVisible()
    expect(screen.getByText('52:54:00:ab:cd:ef')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copy vda' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Hardware' })).toBeNull()
  })

  it('shows legacy XML for a read-only account', () => {
    renderPage({
      view: 'xml',
      abilities: backendReader,
      xml: { xml: { host: previewDetail.host, xml: '<domain><name>build</name></domain>' } }
    })
    expect(screen.getByRole('group', { name: 'Domain XML editor' })).toHaveTextContent('<name>build</name>')
  })

  it('says why there is no XML without failing the tab', () => {
    renderPage({ view: 'xml', abilities: backendReader, xml: { failed: true } })
    expect(screen.getByText('The XML could not be loaded')).toBeVisible()
  })

  it('explains hidden hardware and XML when backend details are not permitted', () => {
    const { disks, interfaces, graphics, ...summary } = previewDetail.machine
    void disks
    void interfaces
    void graphics
    renderPage({
      view: 'hardware',
      isAdmin: false,
      abilities: viewerOnly,
      detail: { ...previewDetail, machine: summary },
      xml: { restricted: true }
    })
    expect(screen.getByText(/Hardware details need the permission/)).toBeVisible()
  })
})

describe('Activity tab', () => {
  it('shows the activity the server rendered', () => {
    renderPage({ view: 'activity', activity: <div data-testid='activity'>Activity table</div> })
    expect(screen.getByTestId('activity')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Open console' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Console' })).toHaveAttribute(
      'href',
      `/machines/vm/${hostId}/${uuid}/console`
    )
    expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull()
  })
})

describe('Autostart on the overview', () => {
  beforeEach(() => vi.clearAllMocks())

  it('switches autostart', async () => {
    vi.mocked(setVirtualMachineAutostartAction).mockResolvedValue(
      actionOk({ host: previewDetail.host, machine: { ...previewDetail.machine, autostart: false } })
    )
    renderPage({})
    const toggle = screen.getByRole('switch', { name: 'Autostart' })
    expect(toggle).toBeChecked()
    fireEvent.click(toggle)
    await waitFor(() => expect(setVirtualMachineAutostartAction).toHaveBeenCalledWith({ hostId, uuid, enabled: false }))
  })

  it('does not change autostart while the host does not answer', () => {
    renderPage({ detail: { ...previewDetail, host: { ...previewList.hosts[1], hostId } } })
    expect(screen.getByRole('switch', { name: 'Autostart' })).toHaveAttribute('aria-disabled', 'true')
  })
})
