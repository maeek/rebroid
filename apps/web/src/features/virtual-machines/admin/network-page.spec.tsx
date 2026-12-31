// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  restartVirtualMachineNetworksAction,
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworksAction,
  stopVirtualMachineNetworksAction,
  updateVirtualMachineNetworkConfigAction
} from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { actionError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewNetworkPage, previewNetworkReads, previewStoppedNetworkPage } from './inventory-preview'
import { NetworkPageClient } from './network-page-client'
import { NetworksPageClient } from './networks-page-client'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/admin/virtual-machines/networks',
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/network-actions', () => ({
  startVirtualMachineNetworksAction: vi.fn(),
  stopVirtualMachineNetworksAction: vi.fn(),
  restartVirtualMachineNetworksAction: vi.fn(),
  removeVirtualMachineNetworksAction: vi.fn(),
  updateVirtualMachineNetworkConfigAction: vi.fn(),
  setVirtualMachineNetworkAutostartAction: vi.fn()
}))

vi.mock('@/shared/ui/xml-editor', () => ({
  XmlEditor: ({ value, label, onChange }: Parameters<typeof import('@/shared/ui/xml-editor').XmlEditor>[0]) =>
    onChange ? (
      <textarea
        aria-label={label}
        value={value}
        onChange={event => onChange(event.target.value)}
      />
    ) : (
      <pre aria-label={label}>{value}</pre>
    )
}))

const wrap = { wrapper: QueryClientWrapper }
const done = { ok: true, data: {}, requestId: 'r' }
const everyItem = (items: unknown[]) => Promise.resolve({ ...done, data: items.map(() => done) })

const readConfig = () => {
  const config = previewNetworkPage.config
  if (!config || !('value' in config)) throw new Error('The preview has no configuration')
  return config.value
}

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}

beforeEach(() => {
  vi.mocked(startVirtualMachineNetworksAction).mockImplementation(everyItem as never)
  vi.mocked(stopVirtualMachineNetworksAction).mockImplementation(everyItem as never)
  vi.mocked(setVirtualMachineNetworkAutostartAction).mockResolvedValue(done as never)
  vi.mocked(restartVirtualMachineNetworksAction).mockImplementation(everyItem as never)
  vi.mocked(updateVirtualMachineNetworkConfigAction).mockResolvedValue({
    ok: true,
    data: { live: 'applied' },
    requestId: 'r'
  } as never)
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('NetworkPageClient', () => {
  it('shows the state, forward mode and autostart as chips under the title', () => {
    render(<NetworkPageClient data={previewNetworkPage} />, wrap)
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.textContent).toBe('default')
    expect(screen.getAllByText('Running').length).toBeGreaterThan(1)
    expect(screen.getAllByText('NAT').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Autostart').length).toBeGreaterThan(0)
  })

  it('shows the bridge, address and DHCP range, and links the attached machines tab', () => {
    render(<NetworkPageClient data={previewNetworkPage} />, wrap)
    expect(screen.getAllByText(/virbr0/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/192\.168\.122\.1\/24/).length).toBeGreaterThan(0)
    expect(screen.getByText('192.168.122.2 – 192.168.122.254')).toBeTruthy()
    const tabs = screen.getByRole('navigation', { name: 'Network sections' })
    expect(
      within(tabs)
        .getAllByRole('link')
        .map(link => link.textContent)
    ).toEqual(['Overview', 'Configuration', 'Leases', 'Machines', 'XML'])
    expect(screen.queryByRole('link', { name: 'build-ubuntu' })).toBeNull()
    expect(screen.queryByText('Network XML')).toBeNull()
  })

  it('lists the attached machines on their own tab', () => {
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='machines'
      />,
      wrap
    )
    expect(screen.getByRole('link', { name: 'build-ubuntu' }).getAttribute('href')).toBe(
      '/machines/vm/local/a1000000-0000-4000-8000-000000000001'
    )
    expect(screen.getByText('win11-test')).toBeTruthy()
  })

  it('edits the stored XML on its own tab and saves it against the revision read', async () => {
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='xml'
      />,
      wrap
    )
    const editor = screen.getByRole('textbox', { name: 'Stored definition' })
    expect((editor as HTMLTextAreaElement).value).toContain("<forward mode='nat'/>")
    const xml = (editor as HTMLTextAreaElement).value.replace("<forward mode='nat'/>", "<forward mode='route'/>")
    fireEvent.change(editor, { target: { value: xml } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateVirtualMachineNetworkConfigAction).toHaveBeenCalledWith('local', previewNetworkPage.network?.uuid, {
        expectedRevision: 'r1',
        xml
      })
    )
  })

  it('shows the running XML read-only when the stored definition could not be read', () => {
    render(
      <NetworkPageClient
        data={{ ...previewNetworkPage, config: { failed: true } }}
        view='xml'
      />,
      wrap
    )
    expect(screen.getByText('Network XML')).toBeTruthy()
    expect(screen.getByText(/<forward mode='nat'\/>/)).toBeTruthy()
  })

  it('changes the network type and subnet in the configuration and saves the settings', async () => {
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='configuration'
      />,
      wrap
    )
    expect(screen.getByRole('radio', { name: /NAT/ }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: /Isolated/ }))
    expect(screen.queryByText('Outbound interface')).toBeNull()
    const address = screen.getByRole('textbox', { name: 'Gateway and subnet' })
    fireEvent.change(address, { target: { value: '10.9.0.1/16' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateVirtualMachineNetworkConfigAction).toHaveBeenCalled())
    const [, , change] = vi.mocked(updateVirtualMachineNetworkConfigAction).mock.calls[0]
    expect(change).toMatchObject({
      expectedRevision: 'r1',
      settings: {
        forward: { mode: 'isolated', device: null, natPorts: null },
        ips: [{ family: 'ipv4', address: '10.9.0.1', prefix: 16 }]
      }
    })
  })

  it('shows the saved direct mode again after a discard', () => {
    const config = readConfig()
    const settings = {
      ...config.settings!,
      forward: { mode: 'bridge' as const, device: 'enp1s0', interfaces: ['enp1s0'], natPorts: null },
      ips: []
    }
    render(
      <NetworkPageClient
        data={{ ...previewNetworkPage, config: { value: { ...config, settings } } }}
        view='configuration'
      />,
      wrap
    )
    const mode = (name: string) => screen.getByRole('radio', { name })
    fireEvent.click(mode('VEPA'))
    expect(mode('VEPA')).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(mode('Bridge')).toBeChecked()
  })

  it('keeps an unfinished subnet from being saved', () => {
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='configuration'
      />,
      wrap
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Gateway and subnet' }), { target: { value: '10.9.0' } })
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true)
  })

  it('shows the field a refused setting belongs to', async () => {
    vi.mocked(updateVirtualMachineNetworkConfigAction).mockResolvedValue({
      ok: false,
      requestId: 'r',
      error: {
        message: 'Some of the network settings were refused.',
        code: 'validation',
        status: 422,
        requestId: 'r',
        fieldErrors: { 'ips.0.dhcp.ranges.0.end': ['outside'] }
      }
    } as never)
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='configuration'
      />,
      wrap
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Last address 1' }), { target: { value: '192.168.200.9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('This address is outside the subnet.')).toBeTruthy()
  })

  it('shows the field a value the request does not take belongs to', async () => {
    vi.mocked(updateVirtualMachineNetworkConfigAction).mockResolvedValue({
      ok: false,
      requestId: 'r',
      error: {
        message: 'Review the highlighted fields and try again.',
        code: 'validation',
        status: 400,
        requestId: 'r',
        fieldErrors: { 'settings.mtu': ['Enter a larger or longer value.'] }
      }
    } as never)
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='configuration'
      />,
      wrap
    )
    fireEvent.change(screen.getByRole('spinbutton', { name: 'MTU' }), { target: { value: '-5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('This value is not valid.')).toBeTruthy()
  })

  it('lists the leases with their machines and makes one fixed', async () => {
    render(
      <NetworkPageClient
        data={previewNetworkPage}
        view='leases'
      />,
      wrap
    )
    expect(screen.getByRole('link', { name: 'build-ubuntu' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Make fixed' }))
    await waitFor(() => expect(updateVirtualMachineNetworkConfigAction).toHaveBeenCalled())
    const [, , change] = vi.mocked(updateVirtualMachineNetworkConfigAction).mock.calls[0]
    expect(change).toMatchObject({
      settings: {
        ips: [{ dhcp: { hosts: [{ mac: '52:54:00:aa:01:01', name: 'build-ubuntu', ip: '192.168.122.45' }] } }]
      }
    })
  })

  it('offers a restart while the running network waits for one, and asks first', async () => {
    const config = { ...previewNetworkPage.config, value: { ...readConfig(), restartPending: true } }
    render(
      <NetworkPageClient
        data={{ ...previewNetworkPage, config }}
        view='configuration'
      />,
      wrap
    )
    fireEvent.click(screen.getByRole('button', { name: 'Restart network' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/2 machines lose their connection/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restart network' }))
    await waitFor(() =>
      expect(restartVirtualMachineNetworksAction).toHaveBeenCalledWith([
        { hostId: 'local', uuid: previewNetworkPage.network?.uuid }
      ])
    )
  })

  it('says when the attached machines or the XML could not be read', () => {
    const data = {
      ...previewNetworkPage,
      machines: null,
      xml: { failed: true as const },
      config: { failed: true as const }
    }
    const { unmount } = render(
      <NetworkPageClient
        data={data}
        view='machines'
      />,
      wrap
    )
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
    expect(stopVirtualMachineNetworksAction).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/lose their connection/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop network' }))
    await waitFor(() =>
      expect(stopVirtualMachineNetworksAction).toHaveBeenCalledWith([
        { hostId: 'local', uuid: previewNetworkPage.network?.uuid }
      ])
    )
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('starts an inactive network without asking and turns autostart on', async () => {
    render(<NetworkPageClient data={previewStoppedNetworkPage} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(startVirtualMachineNetworksAction).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Autostart' }))
    await waitFor(() =>
      expect(setVirtualMachineNetworkAutostartAction).toHaveBeenCalledWith({
        hostId: 'local',
        uuid: previewStoppedNetworkPage.network?.uuid,
        enabled: true
      })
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
  it('links the network name and opens the network page on a row click', () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    expect(within(row('host-bridge')).getByRole('link', { name: 'host-bridge' })).toHaveAttribute(
      'href',
      '/admin/virtual-machines/networks/lab-1/n-4'
    )
    fireEvent.click(within(row('host-bridge')).getByText('br0'))
    expect(push).toHaveBeenCalledWith('/admin/virtual-machines/networks/lab-1/n-4')
  })

  it('starts an inactive network from its row action', async () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    fireEvent.click(within(row('isolated-lab')).getByRole('button', { name: 'Start isolated-lab' }))
    await waitFor(() =>
      expect(startVirtualMachineNetworksAction).toHaveBeenCalledWith([{ hostId: 'local', uuid: 'n-2' }])
    )
  })

  it('confirms before stopping from a row action', async () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    fireEvent.click(within(row('host-bridge')).getByRole('button', { name: 'Stop host-bridge' }))
    const dialog = await screen.findByRole('dialog')
    expect(stopVirtualMachineNetworksAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop network' }))
    await waitFor(() =>
      expect(stopVirtualMachineNetworksAction).toHaveBeenCalledWith([{ hostId: 'lab-1', uuid: 'n-4' }])
    )
  })

  it('shows the bulk actions for the selected rows and applies each to the networks it fits', async () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    fireEvent.click(within(row('isolated-lab')).getByRole('checkbox'))
    fireEvent.click(within(row('host-bridge')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Start selected' }))
    await waitFor(() => expect(startVirtualMachineNetworksAction).toHaveBeenCalledTimes(1))
    expect(startVirtualMachineNetworksAction).toHaveBeenCalledWith([{ hostId: 'local', uuid: 'n-2' }])
    expect(stopVirtualMachineNetworksAction).not.toHaveBeenCalled()
    await waitFor(() => expect(within(row('isolated-lab')).getByRole('checkbox')).not.toBeChecked())
    expect(within(row('host-bridge')).getByRole('checkbox')).toBeChecked()
  })

  it('stops several networks in one request and keeps the one that failed selected', async () => {
    const reads = previewNetworkReads.map(read => ({
      ...read,
      list: read.list && {
        ...read.list,
        networks: read.list.networks.map(network => ({ ...network, state: 'active' as const }))
      }
    }))
    const refused = actionError({ message: 'In use.', code: 'conflict' })
    vi.mocked(stopVirtualMachineNetworksAction).mockResolvedValue({ ...done, data: [done, refused] } as never)
    render(<NetworksPageClient source={{ value: { ok: true, data: reads } }} />, wrap)
    const checkbox = (name: string) => within(row(name)).getByRole('checkbox')
    fireEvent.click(checkbox('isolated-lab'))
    fireEvent.click(checkbox('host-bridge'))
    fireEvent.click(screen.getByRole('button', { name: 'Stop selected' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Stop/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stopVirtualMachineNetworksAction).toHaveBeenCalledTimes(1)
    const [[sent]] = vi.mocked(stopVirtualMachineNetworksAction).mock.calls
    const names = new Map([
      ['n-2', 'isolated-lab'],
      ['n-4', 'host-bridge']
    ])
    const [stopped, failed] = sent.map(network => names.get(network.uuid) ?? '')
    expect(checkbox(stopped)).not.toBeChecked()
    expect(checkbox(failed)).toBeChecked()
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Some networks could not be stopped', variant: 'danger' })
    )
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
