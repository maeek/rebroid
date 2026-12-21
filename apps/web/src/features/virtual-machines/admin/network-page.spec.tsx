// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworkAction,
  stopVirtualMachineNetworkAction
} from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewNetworkPage, previewNetworkReads, previewStoppedNetworkPage } from './inventory-preview'
import { NetworkPageClient } from './network-page-client'
import { NetworksPageClient } from './networks-page-client'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', () => ({
  usePathname: () => '/virtual-machines/networks',
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/network-actions', () => ({
  startVirtualMachineNetworkAction: vi.fn(),
  stopVirtualMachineNetworkAction: vi.fn(),
  setVirtualMachineNetworkAutostartAction: vi.fn()
}))

const wrap = { wrapper: QueryClientWrapper }
const done = { ok: true, data: {}, requestId: 'r' }

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}

beforeEach(() => {
  vi.mocked(startVirtualMachineNetworkAction).mockResolvedValue(done as never)
  vi.mocked(stopVirtualMachineNetworkAction).mockResolvedValue(done as never)
  vi.mocked(setVirtualMachineNetworkAutostartAction).mockResolvedValue(done as never)
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('NetworkPageClient', () => {
  it('shows the state, forward mode and autostart as chips under the title', () => {
    render(<NetworkPageClient data={previewNetworkPage} />, wrap)
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.textContent).toBe('default')
    expect(screen.getAllByText('Active').length).toBeGreaterThan(1)
    expect(screen.getAllByText('NAT').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Autostart').length).toBeGreaterThan(0)
  })

  it('shows the bridge, address, DHCP range, attached machines and the XML', () => {
    render(<NetworkPageClient data={previewNetworkPage} />, wrap)
    expect(screen.getAllByText(/virbr0/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/192\.168\.122\.1\/24/).length).toBeGreaterThan(0)
    expect(screen.getByText('192.168.122.2 – 192.168.122.254')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'build-ubuntu' }).getAttribute('href')).toBe(
      '/virtual-machines/machines/local/a1000000-0000-4000-8000-000000000001'
    )
    expect(screen.getByText('win11-test')).toBeTruthy()
    expect(screen.queryByText('Network XML')).toBeNull()
  })

  it('shows the XML on its own tab', () => {
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='xml'
      />,
      wrap
    )
    expect(screen.getByText('Network XML')).toBeTruthy()
    expect(screen.getByText(/<forward mode='nat'\/>/)).toBeTruthy()
  })

  it('says when the attached machines or the XML could not be read', () => {
    const data = { ...previewNetworkPage, machines: null, xml: { failed: true as const } }
    const { unmount } = render(<NetworkPageClient data={data} />, wrap)
    expect(screen.getByText('The attached machines could not be read.')).toBeTruthy()
    unmount()
    render(
      <NetworkPageClient
        data={data}
        view='xml'
      />,
      wrap
    )
    expect(screen.getByText('The XML could not be loaded')).toBeTruthy()
  })

  it('asks before stopping an active network and then stops it', async () => {
    render(<NetworkPageClient data={previewNetworkPage} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(stopVirtualMachineNetworkAction).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/lose their connection/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop network' }))
    await waitFor(() =>
      expect(stopVirtualMachineNetworkAction).toHaveBeenCalledWith('local', previewNetworkPage.network?.uuid)
    )
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('starts an inactive network without asking and turns autostart on', async () => {
    render(<NetworkPageClient data={previewStoppedNetworkPage} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(startVirtualMachineNetworkAction).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Autostart' }))
    await waitFor(() =>
      expect(setVirtualMachineNetworkAutostartAction).toHaveBeenCalledWith(
        'local',
        previewStoppedNetworkPage.network?.uuid,
        true
      )
    )
  })

  it('shows the host notice and no network while the host has not been read', () => {
    render(
      <NetworkPageClient
        data={{
          host: { ...previewNetworkPage.host, state: 'connecting', available: false, refreshedAt: null },
          network: null,
          xml: { failed: true },
          machines: null
        }}
      />,
      wrap
    )
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.queryByText('Network XML')).toBeNull()
  })

  it('shows the load failure', () => {
    render(<NetworkPageClient requestId='req-1' />, wrap)
    expect(screen.getByText('Could not load the network')).toBeTruthy()
  })
})

describe('NetworksPageClient actions', () => {
  it('opens the network page on a row click', () => {
    render(<NetworksPageClient reads={previewNetworkReads} />, wrap)
    fireEvent.click(within(row('host-bridge')).getByText('host-bridge'))
    expect(push).toHaveBeenCalledWith('/virtual-machines/networks/lab-1/n-4')
  })

  it('starts an inactive network from its row action', async () => {
    render(<NetworksPageClient reads={previewNetworkReads} />, wrap)
    fireEvent.click(within(row('isolated-lab')).getByRole('button', { name: 'Start isolated-lab' }))
    await waitFor(() => expect(startVirtualMachineNetworkAction).toHaveBeenCalledWith('local', 'n-2'))
  })

  it('confirms before stopping from a row action', async () => {
    render(<NetworksPageClient reads={previewNetworkReads} />, wrap)
    fireEvent.click(within(row('host-bridge')).getByRole('button', { name: 'Stop host-bridge' }))
    const dialog = await screen.findByRole('dialog')
    expect(stopVirtualMachineNetworkAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop network' }))
    await waitFor(() => expect(stopVirtualMachineNetworkAction).toHaveBeenCalledWith('lab-1', 'n-4'))
  })

  it('shows the bulk actions for the selected rows and applies each to the networks it fits', async () => {
    render(<NetworksPageClient reads={previewNetworkReads} />, wrap)
    fireEvent.click(within(row('isolated-lab')).getByRole('checkbox'))
    fireEvent.click(within(row('host-bridge')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Start selected' }))
    await waitFor(() => expect(startVirtualMachineNetworkAction).toHaveBeenCalledTimes(1))
    expect(startVirtualMachineNetworkAction).toHaveBeenCalledWith('local', 'n-2')
    expect(stopVirtualMachineNetworkAction).not.toHaveBeenCalled()
  })
})
