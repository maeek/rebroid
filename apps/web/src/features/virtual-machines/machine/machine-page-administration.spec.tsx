// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forceOffVirtualMachine } from '@/lib/http/force-off-virtual-machine'
import { releaseVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/adoption-actions'
import {
  startVirtualMachineAction,
  updateVirtualMachineDefinitionAction,
  shutdownVirtualMachineAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionOk } from '@/shared/actions/action-result'
import { virtualMachineViews } from '@/shared/model/machines/virtual-machine-links'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { previewAccounts, previewDetail, previewList } from '../admin/raw-machines-preview'
import { previewDefinition } from './devices/preview-definition'
import { MachinePageClient, MachinePageFailure, type MachinePageProps } from './machine-page-client'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

vi.mock('@/shared/model/recent-apps/recent-apps', async importOriginal => ({
  ...(await importOriginal<typeof import('@/shared/model/recent-apps/recent-apps')>()),
  rememberRecentApp: vi.fn()
}))
vi.mock('../console/vm-docked-console', () => ({
  VmDockedConsole: () => <div data-testid='admin-console' />
}))

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn(),
  toastFailure: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/machines/vm/local/x',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('./devices/preview-definition', () => ({ previewDefinition: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/adoption-actions', () => ({
  adoptVirtualMachineAction: vi.fn(),
  assignVirtualMachineOwnerAction: vi.fn(),
  releaseVirtualMachineAction: vi.fn()
}))
vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: vi.fn(),
  startVirtualMachinesAction: vi.fn(),
  updateVirtualMachineDefinitionAction: vi.fn(),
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

vi.mock('@/shared/ui/xml-editor', () => ({
  XmlEditor: ({
    value,
    label,
    onChange,
    onCursorOffsetChange,
    highlight
  }: Parameters<typeof import('@/shared/ui/xml-editor').XmlEditor>[0]) => (
    <div
      role='group'
      aria-label={`${label} editor`}
      data-highlight={JSON.stringify(highlight?.ranges)}
      data-jump={highlight?.request}
    >
      {onChange ? (
        <textarea
          aria-label={label}
          value={value}
          onChange={event => onChange(event.target.value)}
          onClick={event => onCursorOffsetChange?.(event.currentTarget.selectionStart)}
        />
      ) : (
        <pre>{value}</pre>
      )}
    </div>
  )
}))

vi.mock('./devices/definition-xml-diff', () => ({
  DefinitionXmlDiff: ({ before, after }: { before: string; after: string }) => (
    <div
      role='group'
      aria-label='XML comparison'
      data-before={before}
      data-after={after}
    />
  )
}))

vi.mock('./devices/use-machine-definition', () => ({
  machineDefinitionQueryKey: (hostId: string, uuid: string) => ['virtual-machines', 'definition', hostId, uuid],
  useMachineDefinition: () => ({
    data: {
      revision: 'r1',
      running: false,
      persistent: true,
      resources: { vcpus: 4, memoryMiB: 8192 },
      devices: [
        {
          id: 'disk:vda',
          kind: 'disk',
          summary: 'vda',
          xml: '<disk/>',
          fields: {
            device: 'disk',
            target: 'vda',
            bus: 'virtio',
            format: 'qcow2',
            sourceType: 'file',
            file: '/var/lib/libvirt/images/build-ubuntu.qcow2',
            pool: null,
            volume: null,
            readOnly: false
          }
        },
        {
          id: 'interface:52:54:00:ab:cd:ef',
          kind: 'interface',
          summary: 'net',
          xml: '<interface/>',
          fields: { mac: '52:54:00:ab:cd:ef', sourceType: 'network', network: 'default', bridge: null, model: 'virtio' }
        }
      ]
    },
    isError: false,
    isFetching: false,
    refetch: vi.fn()
  })
}))

const xml: RawMachineXml = {
  xml: { host: previewList.hosts[0], xml: "<domain type='kvm'><name>build-ubuntu</name></domain>" }
}

/** The machine page as an administrator who does not own the machine sees it. */
const AdministratorPage = (props: Partial<MachinePageProps>) => (
  <MachinePageClient
    detail={previewDetail}
    abilities={virtualMachineAbilities({}, true)}
    views={virtualMachineViews}
    view='overview'
    isAdmin
    viewerUserId='root'
    accounts={previewAccounts}
    {...props}
  />
)

const renderPage = (detail: VirtualMachineDetailRead = previewDetail, pageXml: RawMachineXml = xml) =>
  render(
    <AdministratorPage
      detail={detail}
      xml={pageXml}
    />,
    { wrapper: QueryClientWrapper }
  )

const unowned = (overrides: Partial<VirtualMachineDetailRead['machine']> = {}): VirtualMachineDetailRead => ({
  ...previewDetail,
  machine: { ...previewDetail.machine, ownerUserId: null, ...overrides }
})

describe('machine page for an administrator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stubViewport('desktop')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows compact identity, collapsed technical details and a console tab', () => {
    renderPage()
    const tabs = screen.getByRole('navigation', { name: 'Machine sections' })
    expect(
      within(tabs)
        .getAllByRole('link')
        .map(link => link.textContent)
    ).toEqual(['Overview', 'Files', 'Hardware', 'Health', 'Snapshots', 'Workflows', 'Recovery', 'Console', 'Activity'])
    expect(within(tabs).getByRole('link', { name: 'Hardware' })).toHaveAttribute(
      'href',
      `/machines/vm/local/${previewDetail.machine.uuid}/hardware`
    )
    const identity = screen.getByRole('region', { name: 'Overview' })
    expect(within(identity).queryByText(previewDetail.machine.uuid)).toBeNull()
    const technical = screen.getByRole('region', { name: 'Technical details' })
    expect(within(technical).getByText(previewDetail.machine.uuid)).not.toBeVisible()
    fireEvent.click(within(technical).getByText('Technical details'))
    expect(within(technical).getByText(previewDetail.machine.uuid)).toBeVisible()
    expect(within(identity).getByText('Ada Lovelace')).toBeVisible()
    expect(within(identity).getByText('UEFI')).toBeVisible()
    expect(within(identity).getByText('8 GiB')).toBeVisible()
    expect(within(tabs).getByRole('link', { name: 'Console' })).toHaveAttribute(
      'href',
      `/machines/vm/local/${previewDetail.machine.uuid}/console`
    )
    expect(screen.queryByRole('link', { name: 'Open console' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Capabilities' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Domain XML editor' })).toBeNull()
  })

  it('lists the capabilities with their states on the console subpage', () => {
    render(
      <AdministratorPage
        detail={previewDetail}
        view='console'
      />,
      { wrapper: QueryClientWrapper }
    )
    const console = screen.getByRole('region', { name: 'Capabilities' })
    expect(within(console).getByText('Ready')).toBeVisible()
    expect(within(console).getByText('Guest agent connected')).toBeVisible()
    expect(within(console).getByText('Keyboard')).toBeVisible()
  })

  it.each([true, false])('reads the tuning for administrators only (administrator=%s)', async isAdmin => {
    const requests = vi.fn((url: string) => Promise.reject(new Error(url)))
    vi.stubGlobal('fetch', requests)
    const abilities = virtualMachineAbilities(
      {
        'virtual-machines:view': true,
        'virtual-machines:view-backend-details': true,
        'virtual-machines:edit-details': true
      },
      isAdmin
    )
    render(
      <AdministratorPage
        detail={previewDetail}
        view='hardware'
        isAdmin={isAdmin}
        abilities={abilities}
      />,
      { wrapper: QueryClientWrapper }
    )
    fireEvent.click(screen.getByRole('button', { name: 'vda' }))
    const adminReads = () => requests.mock.calls.filter(([url]) => /\/(tuning|disks)/.test(url)).length
    await waitFor(() => expect(requests).toHaveBeenCalled())
    if (isAdmin) await waitFor(() => expect(adminReads()).toBeGreaterThan(0))
    else expect(adminReads()).toBe(0)
    vi.unstubAllGlobals()
  })

  it('groups devices in the hardware navigation, with links to the pool volume and the network', () => {
    render(
      <AdministratorPage
        detail={previewDetail}
        view='hardware'
        links={{
          disks: {
            vda: {
              href: withQuery(
                pagePath('/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]', {
                  hostId: 'local',
                  poolUuid: 'p1'
                }),
                { q: 'a' }
              ),
              pool: 'default',
              volume: 'a'
            }
          },
          networks: {
            default: pagePath('/admin/virtual-machines/networks/[hostId]/[networkUuid]', {
              hostId: 'local',
              networkUuid: 'n1'
            })
          }
        }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('heading', { name: 'Storage' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Network' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Processor and memory' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'vda' })).toBeVisible()
    const hrefs = screen.getAllByRole('link').map(link => link.getAttribute('href'))
    expect(hrefs).toContain('/admin/virtual-machines/storage-pools/local/p1?q=a')
    expect(hrefs).toContain('/admin/virtual-machines/networks/local/n1')
    expect(screen.getAllByRole('button', { name: 'Add device' })[0]!).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Hardware' })).toBeNull()
  })

  it('stages an input device and saves the edited XML against the original revision', async () => {
    vi.mocked(updateVirtualMachineDefinitionAction).mockResolvedValueOnce(
      actionOk({
        revision: 'r2',
        persistent: true,
        running: false,
        resources: { vcpus: 4, memoryMiB: 8192 },
        devices: [],
        appliesAt: 'already'
      })
    )
    render(
      <AdministratorPage
        detail={previewDetail}
        view='hardware'
      />,
      { wrapper: QueryClientWrapper }
    )
    fireEvent.click(screen.getAllByRole('button', { name: 'Add device' })[0]!)
    fireEvent.click(await screen.findByText('Input device'))
    const input = await screen.findByRole('combobox', { name: 'Type' })
    fireEvent.click(input)
    fireEvent.input(input, { target: { value: 'keyboard' }, inputType: 'insertText' })
    fireEvent.click(await screen.findByRole('option', { name: 'Keyboard' }))
    expect(updateVirtualMachineDefinitionAction).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Processor' }))
    fireEvent.click(screen.getByRole('radio', { name: '6 vCPU' }))
    const definition = {
      revision: 'r1',
      persistent: true,
      running: false,
      resources: { vcpus: 4, memoryMiB: 8192 },
      devices: []
    }
    vi.mocked(previewDefinition)
      .mockResolvedValueOnce(actionOk({ xml: '<domain><devices/></domain>', definition }))
      .mockResolvedValueOnce(
        actionOk({ xml: '<domain><devices><input type="keyboard" bus="usb"/></devices></domain>', definition })
      )
    fireEvent.click(await screen.findByRole('button', { name: 'Review changes' }))
    const dialog = await screen.findByRole('dialog', { name: 'Review changes' })
    expect(within(dialog).getByRole('region', { name: 'Processor' })).toBeVisible()
    const group = within(dialog).getByRole('region', { name: 'Input device' })
    expect(within(group).getByText('Added')).toBeVisible()
    expect(within(group).getByLabelText('After: Keyboard')).toBeVisible()
    expect(within(group).getByLabelText('After: USB')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'XML' }))
    const comparison = await within(dialog).findByRole('group', { name: 'XML comparison' })
    expect(comparison).toHaveAttribute('data-after', expect.stringContaining('<input type="keyboard" bus="usb"/>'))
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Visual' }))
    expect(within(dialog).getByRole('region', { name: 'Input device' })).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateVirtualMachineDefinitionAction).toHaveBeenCalledWith({
        hostId: previewDetail.machine.hostId,
        uuid: previewDetail.machine.uuid,
        change: {
          expectedRevision: 'r1',
          resources: { vcpus: 6, memoryMiB: 8192 },
          devices: [{ op: 'add', id: 'new:0', kind: 'input', xml: '<input type="keyboard" bus="usb"/>' }]
        }
      })
    )
  })

  it('navigates the editable domain XML and stages a device without losing manual edits', async () => {
    const domain =
      '<domain><name>build-ubuntu</name><vcpu>4</vcpu><devices><input type="mouse" bus="usb"/><video><model type="virtio"/></video></devices></domain>'
    const definition = {
      revision: 'r1',
      persistent: true,
      running: false,
      resources: { vcpus: 4, memoryMiB: 8192 },
      devices: []
    }
    vi.mocked(previewDefinition).mockResolvedValueOnce(actionOk({ xml: domain, definition }))
    render(
      <AdministratorPage
        detail={previewDetail}
        view='hardware'
      />,
      { wrapper: QueryClientWrapper }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Domain XML' }))
    const editor = await screen.findByRole('group', { name: 'Domain XML editor' })
    expect(screen.getByRole('button', { name: 'Hardware' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add device' })).toBeVisible()
    const video = screen.getByRole('button', { name: 'Video adapter' })
    expect(within(video).getByText('VirtIO')).toBeVisible()
    fireEvent.click(video)
    expect(video).toHaveAttribute('aria-current', 'true')
    const start = domain.indexOf('<video>')
    const end = domain.indexOf('</video>') + '</video>'.length
    expect(editor).toHaveAttribute('data-highlight', JSON.stringify([{ start, end }]))
    const textarea = within(editor).getByRole<HTMLTextAreaElement>('textbox')
    textarea.setSelectionRange(domain.indexOf('mouse'), domain.indexOf('mouse'))
    fireEvent.click(textarea)
    expect(screen.getByRole('button', { name: 'Input device' })).toHaveAttribute('aria-current', 'true')
    expect(video).toHaveAttribute('aria-current', 'false')
    expect(editor).not.toHaveAttribute('data-jump')
    const edited = domain.replace('bus="usb"', 'bus="virtio"')
    fireEvent.change(within(editor).getByRole('textbox'), { target: { value: edited } })
    expect(within(screen.getByRole('button', { name: 'Input device' })).getByText('VirtIO')).toBeVisible()
    vi.mocked(previewDefinition).mockResolvedValueOnce(actionOk({ xml: edited, definition }))
    fireEvent.click(screen.getByRole('button', { name: 'Add device' }))
    fireEvent.click(await screen.findByText('Sound card'))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Domain XML editor' })).toBeNull())
    expect(previewDefinition).toHaveBeenLastCalledWith(previewDetail.machine.hostId, previewDetail.machine.uuid, {
      expectedRevision: 'r1',
      devices: [],
      domainXml: edited
    })
    expect(screen.getByRole('button', { name: 'Sound card' })).toHaveAttribute('aria-current', 'true')
    expect(updateVirtualMachineDefinitionAction).not.toHaveBeenCalled()
  })

  it('shows legacy XML for transient machines', () => {
    render(
      <AdministratorPage
        detail={{ ...previewDetail, machine: { ...previewDetail.machine, persistent: false } }}
        view='xml'
        xml={xml}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('group', { name: 'Domain XML editor' })).toHaveTextContent('<name>build-ubuntu</name>')
    expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull()
  })

  it('says when the XML could not be loaded without failing the page', () => {
    render(
      <AdministratorPage
        detail={{ ...previewDetail, machine: { ...previewDetail.machine, persistent: false } }}
        view='xml'
        xml={{ failed: true }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText('The XML could not be loaded')).toBeVisible()
  })

  it('offers Adopt but not Release for an unowned machine', () => {
    renderPage(unowned())
    const identity = screen.getByRole('region', { name: 'Overview' })
    expect(within(identity).getByRole('button', { name: 'Adopt' })).toBeVisible()
    expect(within(identity).getByText('Unowned')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Release' })).toBeNull()
  })

  it("leaves someone else's console closed until it is opened, and keeps the machine out of the recent ones", () => {
    const view = renderPage()
    expect(screen.queryByTestId('admin-console')).toBeNull()
    // The phone pane and the desktop notice both say it; CSS shows one of them.
    expect(screen.getAllByText('Console closed')).toHaveLength(2)
    expect(rememberRecentApp).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Open console' })[0])
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
    expect(rememberRecentApp).toHaveBeenCalledTimes(1)
    // It stays open while the sections change.
    view.rerender(<AdministratorPage view='hardware' />)
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
  })

  it("shows someone else's stopped machine as stopped, with Start instead of Open console", () => {
    renderPage({ ...previewDetail, machine: { ...previewDetail.machine, state: 'shutoff', stateReason: 'shutdown' } })
    expect(screen.queryByRole('button', { name: 'Open console' })).toBeNull()
    vi.mocked(startVirtualMachineAction).mockReturnValue(new Promise(() => undefined))
    const title = 'The virtual machine is stopped.'
    const stopped = screen.getAllByRole('status').find(state => within(state).queryByText(title))!
    fireEvent.click(within(stopped).getByRole('button', { name: 'Start' }))
    expect(startVirtualMachineAction).toHaveBeenCalled()
    expect(screen.queryByTestId('admin-console')).toBeNull()
  })

  it("opens the console of the administrator's own machine, and keeps it when the machine is released", () => {
    const view = render(<AdministratorPage viewerUserId={previewDetail.machine.ownerUserId ?? undefined} />, {
      wrapper: QueryClientWrapper
    })
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
    view.rerender(
      <AdministratorPage
        detail={unowned()}
        viewerUserId={previewDetail.machine.ownerUserId ?? undefined}
      />
    )
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
  })

  it('tells an owner whose account is gone from no owner', () => {
    renderPage({ ...previewDetail, machine: { ...previewDetail.machine, ownerUserId: 'removed' } })
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(within(overview).getByText('Unknown account')).toBeVisible()
    expect(within(overview).getByRole('button', { name: 'Release' })).toBeVisible()
  })

  it('warns that a definition was not read completely', () => {
    const warning = previewList.machines.find(machine => machine.warning)?.warning
    renderPage(unowned({ warning }))
    expect(screen.getByText(/definition could not be read completely/)).toBeVisible()
    expect(screen.getByText(/could not be parsed/)).toBeVisible()
  })

  it('shows a transient machine as a read-only list of devices', () => {
    render(
      <AdministratorPage
        detail={unowned({ persistent: false })}
        view='hardware'
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('list', { name: 'Disks' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add device' })).toBeNull()
  })

  it('shows neither the technical details nor the administrator actions to other accounts', () => {
    render(
      <AdministratorPage
        abilities={virtualMachineAbilities(
          { 'virtual-machines:view': true, 'virtual-machines:open-console': true },
          false
        )}
        isAdmin={false}
        accounts={[]}
        detail={unowned({ warning: { code: 'x', message: 'Not parsed.' } as never })}
        xml={xml}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.queryByRole('region', { name: 'Technical details' })).toBeNull()
    expect(screen.queryByText(/Not parsed/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Adopt' })).toBeNull()
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
  })

  it('offers Change owner and Release for an owned machine, and releases after confirming', async () => {
    vi.mocked(releaseVirtualMachineAction).mockResolvedValue(
      actionOk({
        hostId: 'local',
        uuid: previewDetail.machine.uuid,
        ownerUserId: null,
        tags: [],
        note: '',
        displayName: 'Build server',
        icon: 'ubuntu'
      })
    )
    renderPage()
    expect(screen.getByRole('link', { name: 'Machines' })).toHaveAttribute('href', '/machines')
    fireEvent.click(screen.getByRole('button', { name: 'Change owner' }))
    const transfer = await screen.findByRole('dialog', { name: 'Change owner of build-ubuntu' })
    fireEvent.click(within(transfer).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Release' }))
    const confirm = await screen.findByRole('dialog', { name: 'Release Build server?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Release' }))
    await waitFor(() =>
      expect(releaseVirtualMachineAction).toHaveBeenCalledWith({ hostId: 'local', uuid: previewDetail.machine.uuid })
    )
  })

  it('shuts a running machine down from the header and asks before forcing it off', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...previewDetail.machine, state: 'running' as const } })
    )
    vi.mocked(forceOffVirtualMachine).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...previewDetail.machine, state: 'shutoff' as const } })
    )
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Shut down' }))
    const shutdownDialog = await screen.findByRole('dialog', { name: 'Shut down Build server?' })
    expect(shutdownVirtualMachineAction).not.toHaveBeenCalled()
    fireEvent.click(within(shutdownDialog).getByRole('button', { name: 'Shut down' }))
    await waitFor(() =>
      expect(shutdownVirtualMachineAction).toHaveBeenCalledWith({ hostId: 'local', uuid: previewDetail.machine.uuid })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Force off' }))
    const dialog = await screen.findByRole('dialog', { name: 'Force off Build server?' })
    expect(forceOffVirtualMachine).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Force off' }))
    await waitFor(() => expect(forceOffVirtualMachine).toHaveBeenCalledWith('local', previewDetail.machine.uuid))
  })

  it('offers Start directly for a stopped machine', () => {
    renderPage(unowned({ state: 'shutoff', stateReason: 'shutdown' }))
    // In the header and in place of the console.
    expect(screen.getAllByRole('button', { name: 'Start' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Shut down' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Performance' })).toBeNull()
  })

  it('shows the load failure when the machine could not be read', () => {
    render(
      <MachinePageFailure
        hostId={previewDetail.machine.hostId}
        requestId='req-3'
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('link', { name: 'Back to Machines' })).toHaveAttribute('href', '/machines')
  })
})
