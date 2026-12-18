// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { releaseVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/adoption-actions'
import {
  forceOffVirtualMachineAction,
  shutdownVirtualMachineAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { RawMachinePageClient } from './raw-machine-page-client'
import { previewAccounts, previewDetail, previewList } from './raw-machines-preview'
import type { RawMachineXml } from './raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn(),
  toastFailure: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/virtual-machines/machines/local/x',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/adoption-actions', () => ({
  adoptVirtualMachineAction: vi.fn(),
  assignVirtualMachineOwnerAction: vi.fn(),
  releaseVirtualMachineAction: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: vi.fn(),
  resumeVirtualMachineAction: vi.fn(),
  shutdownVirtualMachineAction: vi.fn(),
  forceOffVirtualMachineAction: vi.fn(),
  pauseVirtualMachineAction: vi.fn(),
  rebootVirtualMachineAction: vi.fn(),
  resetVirtualMachineAction: vi.fn(),
  setVirtualMachineAutostartAction: vi.fn(),
  updateVirtualMachineDetailsAction: vi.fn(),
  setUpVirtualMachineConsoleAction: vi.fn(),
  setVirtualMachineKeyboardLayoutAction: vi.fn()
}))

const xml: RawMachineXml = {
  xml: { host: previewList.hosts[0], xml: "<domain type='kvm'><name>build-ubuntu</name></domain>" }
}

const renderPage = (detail: VirtualMachineDetailRead = previewDetail, pageXml: RawMachineXml = xml) =>
  render(
    <RawMachinePageClient
      detail={detail}
      xml={pageXml}
      accounts={previewAccounts}
      live={false}
    />,
    { wrapper: QueryClientWrapper }
  )

const unowned = (overrides: Partial<VirtualMachineDetailRead['machine']> = {}): VirtualMachineDetailRead => ({
  ...previewDetail,
  machine: { ...previewDetail.machine, ownerUserId: null, ...overrides }
})

describe('raw machine page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows identity, hardware, console readiness and XML', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Build server' })).toBeVisible()
    const identity = screen.getByRole('region', { name: 'Identity' })
    expect(within(identity).getByText(previewDetail.machine.uuid)).toBeVisible()
    expect(within(identity).getByText('build-ubuntu')).toBeVisible()
    expect(within(identity).getByText('Ada Lovelace')).toBeVisible()
    expect(within(identity).getByText('UEFI')).toBeVisible()
    expect(within(identity).getByText('8 GB')).toBeVisible()

    const hardware = screen.getByRole('region', { name: 'Hardware' })
    expect(within(hardware).getByText('vda')).toBeVisible()
    expect(within(hardware).getByText('/var/lib/libvirt/images/build-ubuntu.qcow2')).toBeVisible()
    expect(within(hardware).getByText('52:54:00:ab:cd:ef')).toBeVisible()
    expect(within(hardware).getByText('Network default')).toBeVisible()

    const console = screen.getByRole('region', { name: 'Console readiness' })
    expect(within(console).getByText('Ready')).toBeVisible()
    expect(within(console).getByText('Guest agent connected')).toBeVisible()
    expect(within(console).getByRole('link', { name: 'Open console' })).toHaveAttribute(
      'href',
      `/viewer/vm/local/${previewDetail.machine.uuid}`
    )
    expect(screen.getByRole('region', { name: 'Domain XML XML' })).toHaveTextContent('<name>build-ubuntu</name>')
  })

  it('links disks to their pool volume and networks to their page, and lists capabilities with states', () => {
    render(
      <RawMachinePageClient
        detail={previewDetail}
        xml={xml}
        accounts={previewAccounts}
        live={false}
        links={{
          disks: { vda: { href: '/virtual-machines/storage-pools/local/p1?volume=a', pool: 'default', volume: 'a' } },
          networks: { default: '/virtual-machines/networks/local/n1' }
        }}
      />,
      { wrapper: QueryClientWrapper }
    )
    const hardware = screen.getByRole('region', { name: 'Hardware' })
    expect(within(hardware).getByRole('link', { name: '/var/lib/libvirt/images/build-ubuntu.qcow2' })).toHaveAttribute(
      'href',
      '/virtual-machines/storage-pools/local/p1?volume=a'
    )
    expect(within(hardware).getByRole('link', { name: 'Network default' })).toHaveAttribute(
      'href',
      '/virtual-machines/networks/local/n1'
    )
    const console = screen.getByRole('region', { name: 'Console readiness' })
    expect(within(console).getByText('Keyboard')).toBeVisible()
    expect(within(console).getAllByText('On').length).toBeGreaterThan(0)
  })

  it('explains hardware and XML an account without backend details cannot see', () => {
    const { disks, interfaces, graphics, ...summary } = previewDetail.machine
    void disks
    void interfaces
    void graphics
    renderPage({ ...previewDetail, machine: summary }, { restricted: true })
    expect(screen.getByText(/Hardware details need the permission/)).toBeVisible()
    expect(screen.getByText(/The XML needs the permission/)).toBeVisible()
  })

  it('says when the XML could not be loaded without failing the page', () => {
    renderPage(previewDetail, { failed: true })
    expect(screen.getByText('The XML could not be loaded')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Identity' })).toBeVisible()
  })

  it('offers Adopt for an unowned machine and hides the machine page link', () => {
    renderPage(unowned())
    const identity = screen.getByRole('region', { name: 'Identity' })
    expect(within(identity).getByRole('button', { name: 'Adopt' })).toBeVisible()
    expect(within(identity).getByText('Unowned')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Open machine page' })).toBeNull()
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
    expect(screen.getByRole('link', { name: 'Open machine page' })).toHaveAttribute(
      'href',
      `/machines/vm/local/${previewDetail.machine.uuid}`
    )
    fireEvent.click(screen.getByRole('button', { name: 'Change owner' }))
    const transfer = await screen.findByRole('dialog', { name: 'Change owner of build-ubuntu' })
    fireEvent.click(within(transfer).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Release' }))
    const confirm = await screen.findByRole('dialog', { name: 'Release Build server?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Release' }))
    await waitFor(() => expect(releaseVirtualMachineAction).toHaveBeenCalledWith('local', previewDetail.machine.uuid))
  })

  it('shuts a running machine down from the header and asks before forcing it off', async () => {
    vi.mocked(shutdownVirtualMachineAction).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...previewDetail.machine, state: 'running' as const } })
    )
    vi.mocked(forceOffVirtualMachineAction).mockResolvedValue(
      actionOk({ host: previewList.hosts[0], machine: { ...previewDetail.machine, state: 'shutoff' as const } })
    )
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Shut down' }))
    const shutdownDialog = await screen.findByRole('dialog', { name: 'Shut down Build server?' })
    expect(shutdownVirtualMachineAction).not.toHaveBeenCalled()
    fireEvent.click(within(shutdownDialog).getByRole('button', { name: 'Shut down' }))
    await waitFor(() => expect(shutdownVirtualMachineAction).toHaveBeenCalledWith('local', previewDetail.machine.uuid))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Force off' }))
    const dialog = await screen.findByRole('dialog', { name: 'Force off Build server?' })
    expect(forceOffVirtualMachineAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Force off' }))
    await waitFor(() => expect(forceOffVirtualMachineAction).toHaveBeenCalledWith('local', previewDetail.machine.uuid))
  })

  it('offers Start for a stopped machine', () => {
    renderPage(unowned({ state: 'shutoff', stateReason: 'shutdown' }))
    expect(screen.getByRole('button', { name: 'Start' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Shut down' })).toBeNull()
  })

  it('shows the load failure when the machine could not be read', () => {
    render(<RawMachinePageClient requestId='req-3' />, { wrapper: QueryClientWrapper })
    expect(screen.getByText('Could not load the machine')).toBeVisible()
  })
})
