// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  restartVirtualMachineNetworksAction,
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworksAction,
  stopVirtualMachineNetworksAction,
  updateVirtualMachineNetworkConfigAction
} from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewNetworkPage } from './inventory-preview'
import { NetworkPageClient } from './network-page-client'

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

describe('NetworkPageClient', () => {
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
})
