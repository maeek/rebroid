// @vitest-environment jsdom

import { defaultGuestToolsUrl } from '@rebroid/core/virtual-machines/limits'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { GridViewsProvider } from '@/shared/model/settings/grid-views-context'
import { openAddress } from '@/shared/testing/address-search-params'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewEmptyVolumes, previewNetworkReads, previewPoolReads, previewVolumes } from './inventory-preview'
import { NetworksPageClient } from './networks-page-client'
import { StoragePoolsPageClient } from './storage-pools-page-client'
import { VolumesPageClient } from './volumes-page-client'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', async () => ({
  useParams: () => ({}),
  usePathname: () => '/admin/virtual-machines/networks',
  useRouter: () => ({ push, refresh, replace: vi.fn() }),
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))

const poolActions = vi.hoisted(() => {
  const ok = { ok: true, data: {}, requestId: 'r' }
  const everyItem = async (items: unknown[]) => ({ ...ok, data: items.map(() => ok) })
  return {
    activateStoragePoolsAction: vi.fn(everyItem),
    deactivateStoragePoolsAction: vi.fn(everyItem),
    setStoragePoolsAutostartAction: vi.fn(everyItem),
    removeStoragePoolAction: vi.fn(async () => ok),
    approveGuestToolsAction: vi.fn(async () => ok),
    downloadGuestToolsAction: vi.fn(async () => ({ ...ok, data: { volume: 'virtio-win.iso', sizeBytes: 1 } })),
    removeVolumesAction: vi.fn((_hostId: string, _poolUuid: string, names: string[]) => everyItem(names))
  }
})
vi.mock('@/server/orchestrator/virtual-machines/actions/storage-pool-actions', () => poolActions)

const networkActions = vi.hoisted(() => ({
  removeVirtualMachineNetworksAction: vi.fn(),
  restartVirtualMachineNetworksAction: vi.fn(),
  setVirtualMachineNetworkAutostartAction: vi.fn(async () => ({ ok: true, data: {}, requestId: 'r' })),
  startVirtualMachineNetworksAction: vi.fn(),
  stopVirtualMachineNetworksAction: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/network-actions', () => networkActions)

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}
const rowNames = () =>
  screen
    .getAllByRole('row')
    .filter(candidate => candidate.hasAttribute('data-grid-row-index'))
    .map(candidate => candidate.textContent ?? '')

const wrap = { wrapper: QueryClientWrapper }

beforeEach(() => {
  vi.clearAllMocks()
  openAddress()
})

describe('the networks and the storage as cards', () => {
  it.each([
    ['vm-networks', NetworksPageClient, previewNetworkReads, 'isolated-lab'],
    ['vm-pools', StoragePoolsPageClient, previewPoolReads, 'fast']
  ] as const)('remembers %s on its own, also while the page loads', (list, Page, reads, name) => {
    const page = (props: object) => (
      <GridViewsProvider initial={[list]}>
        <Page {...props} />
      </GridViewsProvider>
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 600))
    const { unmount } = render(page({}), wrap)
    expect(screen.getByRole('radio', { name: 'Cards' })).toBeChecked()
    unmount()

    render(page({ source: { value: { ok: true, data: reads } } }), wrap)
    expect(row(name)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }))
    expect(screen.getByRole('radio', { name: 'Table' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Cards' }))
    expect(document.cookie).toContain(`rebroid-cards-${list}=true`)
    document.cookie = `rebroid-cards-${list}=; Path=/; Max-Age=0`
    vi.restoreAllMocks()
  })
})

describe('autostart in the list of networks and of storage', () => {
  it('changes at once, without opening the row, and keeps the same switch', async () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    const autostart = within(row('isolated-lab')).getByRole('switch', { name: 'Autostart of isolated-lab' })
    expect(autostart).not.toBeChecked()
    fireEvent.click(autostart)
    expect(networkActions.setVirtualMachineNetworkAutostartAction).toHaveBeenCalledWith({
      hostId: 'local',
      uuid: 'n-2',
      enabled: true
    })
    expect(autostart).toHaveAttribute('aria-disabled', 'true')
    expect(autostart).toHaveAttribute('aria-busy', 'true')
    await waitFor(() => expect(autostart).not.toHaveAttribute('aria-disabled', 'true'))
    expect(autostart).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
  })

  it('changes a storage the same way', async () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    const autostart = within(row('fast')).getByRole('switch', { name: 'Autostart of fast' })
    const enabled = autostart.getAttribute('aria-checked') === 'true'
    fireEvent.click(autostart)
    expect(poolActions.setStoragePoolsAutostartAction).toHaveBeenCalledWith(
      [{ hostId: 'local', poolUuid: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' }],
      !enabled
    )
    await waitFor(() => expect(autostart).not.toHaveAttribute('aria-disabled', 'true'))
  })

  it.each([
    ['networks', NetworksPageClient, previewNetworkReads],
    ['storage', StoragePoolsPageClient, previewPoolReads]
  ] as const)('cannot change %s of a host that is away', (_, Page, reads) => {
    const page = (props: object) => <Page {...props} />
    openAddress('/?host=lab-2')
    render(page({ source: { value: { ok: true, data: reads } } }), wrap)
    expect(screen.getByRole('switch', { name: 'Autostart of default' })).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('NetworksPageClient', () => {
  it('lists the networks of several hosts with their addresses and DHCP range', () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    expect(rowNames()).toHaveLength(5)
    const first = row('isolated-lab')
    expect(within(first).getByText('10.20.0.1/24')).toBeTruthy()
    expect(within(first).getByText('Isolated')).toBeTruthy()
    expect(within(row('host-bridge')).getByText('br0')).toBeTruthy()
    expect(screen.getAllByText('192.168.122.2 – 192.168.122.254').length).toBeGreaterThan(0)
  })

  it('says a host is stale, unknown or unreadable instead of showing its rows', () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    expect(screen.getByText(/Agent Lab 2 is unreachable\. States are from/)).toBeTruthy()
    expect(screen.getByText('Agent Lab 3 is connecting. Its machines are not known yet.')).toBeTruthy()
    expect(screen.getByText('Agent Lab 4 could not be read. Its list is not shown.')).toBeTruthy()
    expect(rowNames().some(text => text.includes('Lab 3') || text.includes('Lab 4'))).toBe(false)
  })

  it('opens already filtered to the host in ?host= and ignores an unknown one', () => {
    openAddress('/?host=lab-1')
    const { unmount } = render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    expect(rowNames()).toHaveLength(2)
    expect(rowNames().every(text => text.includes('Lab 1'))).toBe(true)
    unmount()
    openAddress('/?host=gone')
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    expect(rowNames()).toHaveLength(5)
  })

  it('shows the load failure when the hosts could not be read', () => {
    render(
      <NetworksPageClient source={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'req-1' } } }} />,
      wrap
    )
    expect(screen.getByText('Could not load the networks')).toBeTruthy()
  })
})

describe('StoragePoolsPageClient', () => {
  it('reads each capacity as a share, what is allocated of the total and what is free', () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    expect(within(row('fast')).getByText('96% · 192 GB of 200 GB · 8 GB free')).toBeTruthy()
    expect(within(row('empty')).getByText('0% · 0 B of 100 GB · 100 GB free')).toBeTruthy()
    expect(screen.queryAllByRole('meter')).toHaveLength(0)
  })

  it('leaves the capacity empty for a pool with none', () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    expect(within(row('offline')).getAllByText('--').length).toBeGreaterThan(0)
  })

  it('has a checkbox per row and shows the bulk actions for the selected pools', () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    fireEvent.click(within(row('offline')).getByRole('checkbox'))
    const bar = screen.getByRole('button', { name: 'Start' })
    expect(bar).toBeTruthy()
    fireEvent.click(bar)
    expect(poolActions.activateStoragePoolsAction).toHaveBeenCalledWith([
      { hostId: 'lab-1', poolUuid: '3b4c5d6e-7f80-4192-a3b4-c5d6e7f80910' }
    ])
    expect(screen.getByRole('button', { name: 'Stop' }).hasAttribute('disabled')).toBe(true)
  })

  it('keeps the pool that a bulk change failed for selected, and all of them after Cancel', async () => {
    const refused = actionError({ message: 'In use.', code: 'conflict' })
    poolActions.deactivateStoragePoolsAction.mockResolvedValueOnce(actionOk([actionOk({}), refused]) as never)
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    const checkbox = (name: string) => within(row(name)).getByRole('checkbox')
    fireEvent.click(checkbox('fast'))
    fireEvent.click(checkbox('empty'))
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(checkbox('fast')).toBeChecked()
    expect(checkbox('empty')).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // The pools are sent in the order the hosts list them.
    expect(checkbox('fast')).not.toBeChecked()
    expect(checkbox('empty')).toBeChecked()
  })

  it('deselects a pool once it was started', async () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    fireEvent.click(within(row('offline')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(within(row('offline')).getByRole('checkbox')).not.toBeChecked())
  })

  it('notes the stale and unknown hosts and opens a pool on a row click', () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    expect(screen.getByText(/Agent Lab 2 is unreachable\. States are from/)).toBeTruthy()
    expect(screen.getByText('Agent Lab 3 is connecting. Its machines are not known yet.')).toBeTruthy()
    fireEvent.click(within(row('fast')).getByText('ZFS'))
    expect(push).toHaveBeenCalledWith(
      '/admin/virtual-machines/storage-pools/local/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
    )
  })

  it('filters to one host from ?host=', () => {
    openAddress('/?host=lab-2')
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    expect(rowNames()).toHaveLength(1)
  })
})

describe('VolumesPageClient', () => {
  it('lists the pool, its status and its volumes', () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    expect(screen.getByRole('heading', { name: 'default' })).toBeTruthy()
    expect(screen.getAllByText('Running').length).toBeGreaterThan(0)
    expect(within(row('win11-test.qcow2')).getByText('128 GB')).toBeTruthy()
    expect(within(row('win11-test.qcow2')).getByText('96 GB')).toBeTruthy()
    expect(within(row('unreadable.img')).getAllByText('--').length).toBe(2)
  })

  it('shows the capacity on the overview and links the volumes tab', () => {
    render(<VolumesPageClient data={previewVolumes} />, wrap)
    const tabs = screen.getByRole('navigation', { name: 'Storage sections' })
    expect(
      within(tabs)
        .getAllByRole('link')
        .map(link => link.textContent)
    ).toEqual(['Overview', 'Volumes'])
    expect(screen.queryByRole('row')).toBeNull()
    expect(screen.getByText('Volumes', { selector: 'li' })).toBeTruthy()
    const meter = screen.getByRole('meter')
    expect(Number(meter.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(0)
    expect(screen.getByText('Free')).toBeTruthy()
  })

  it('turns autostart off and stops a running pool after a confirmation', async () => {
    render(<VolumesPageClient data={previewVolumes} />, wrap)
    const pool = previewVolumes.pool
    const target = { hostId: pool?.hostId, poolUuid: pool?.uuid }
    fireEvent.click(screen.getByRole('switch', { name: 'Autostart' }))
    expect(poolActions.setStoragePoolsAutostartAction).toHaveBeenCalledWith([target], !pool?.autostart)
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(poolActions.deactivateStoragePoolsAction).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(poolActions.deactivateStoragePoolsAction).toHaveBeenCalledWith([target]))
  })

  it('starts a stopped pool and keeps Remove for it only', () => {
    const inactive = previewVolumes.pool && { ...previewVolumes.pool, state: 'inactive' as const }
    render(<VolumesPageClient data={{ ...previewVolumes, pool: inactive ?? null }} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(poolActions.activateStoragePoolsAction).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Remove storage' }).hasAttribute('disabled')).toBe(false)
  })

  it('cannot remove a running pool', () => {
    render(<VolumesPageClient data={previewVolumes} />, wrap)
    expect(screen.getByRole('button', { name: 'Remove storage' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText('Stop it before removing it.')).toBeTruthy()
  })

  it('removes a pool only after its name is typed', async () => {
    const inactive = previewVolumes.pool && { ...previewVolumes.pool, state: 'inactive' as const }
    render(<VolumesPageClient data={{ ...previewVolumes, pool: inactive ?? null }} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Remove storage' }))
    const dialog = screen.getByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Remove storage' })
    expect(confirm.hasAttribute('disabled')).toBe(true)
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: inactive?.name } })
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(poolActions.removeStoragePoolAction).toHaveBeenCalledWith({
        hostId: inactive?.hostId,
        poolUuid: inactive?.uuid
      })
    )
  })

  it('approves a disc as guest tools from its menu, and no other volume', async () => {
    const volumes = previewVolumes.volumes.volumes ?? []
    const disc = volumes.find(({ name }) => name.endsWith('.iso'))
    if (!disc) throw new Error('The preview has no disc.')
    const page = (isGuestTools: boolean) => (
      <VolumesPageClient
        data={{
          ...previewVolumes,
          volumes: {
            ...previewVolumes.volumes,
            volumes: volumes.map(volume => (volume === disc ? { ...volume, isGuestTools } : volume))
          }
        }}
        view='volumes'
      />
    )
    const { rerender } = render(page(false), wrap)
    fireEvent.contextMenu(row('win11-test.qcow2'))
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: 'Approve as guest tools' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    fireEvent.contextMenu(row(disc.name))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Approve as guest tools' }))
    await waitFor(() =>
      expect(poolActions.approveGuestToolsAction).toHaveBeenCalledWith({
        hostId: previewVolumes.pool?.hostId,
        poolUuid: previewVolumes.pool?.uuid,
        volumeName: disc.name,
        approved: true
      })
    )
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: `${disc.name} approved` })))
    rerender(page(true))
    expect(within(row(disc.name)).getByText('Guest tools')).toBeVisible()
  })

  it('downloads guest tools from the official link, or from another one over HTTPS', async () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    fireEvent.click(screen.getByRole('button', { name: 'Download guest tools' }))
    const dialog = await screen.findByRole('dialog', { name: 'Download guest tools' })
    const link = within(dialog).getByRole('textbox', { name: /Link/ })
    expect(link).toHaveValue(defaultGuestToolsUrl)
    const submit = within(dialog).getByRole('button', { name: 'Download' })
    fireEvent.change(link, { target: { value: 'http://example.org/tools.iso' } })
    expect(submit).toBeDisabled()
    fireEvent.change(link, { target: { value: 'https://example.org/tools.iso' } })
    fireEvent.click(submit)
    await waitFor(() =>
      expect(poolActions.downloadGuestToolsAction).toHaveBeenCalledWith({
        hostId: previewVolumes.pool?.hostId,
        poolUuid: previewVolumes.pool?.uuid,
        url: 'https://example.org/tools.iso',
        sha256: null
      })
    )
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Downloading virtio-win.iso' }))
    )
  })

  it('filters the volumes by format and keeps the filter in the address', async () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
    const sheet = screen.getByRole('dialog')
    fireEvent.click(within(sheet).getByRole('combobox', { name: 'Format' }))
    const option = screen.getByRole('option', { name: 'iso' })
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(rowNames()).toHaveLength(1))
    expect(window.location.search).toBe('?format=iso')
  })

  it('starts with the format in the address, as the server rendered it', () => {
    openAddress('/?format=iso')
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    expect(rowNames()).toHaveLength(1)
  })

  it('sorts by name at first, and puts an unknown size below every known one', () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    const names = () =>
      rowNames().map(text => previewVolumes.volumes.volumes?.find(volume => text.includes(volume.name))?.name)
    expect(names()).toEqual(['build-ubuntu.qcow2', 'ubuntu-24.04.iso', 'unreadable.img', 'win11-test.qcow2'])
    fireEvent.click(screen.getByRole('button', { name: 'Capacity' }))
    expect(names()).toEqual(['win11-test.qcow2', 'build-ubuntu.qcow2', 'ubuntu-24.04.iso', 'unreadable.img'])
  })

  it('offers to delete every selected volume, and the row alone, in the menu of a selected row', async () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    fireEvent.click(within(row('win11-test.qcow2')).getByRole('checkbox'))
    fireEvent.click(within(row('ubuntu-24.04.iso')).getByRole('checkbox'))
    fireEvent.contextMenu(row('win11-test.qcow2'))
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeVisible()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete 2 selected' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(poolActions.removeVolumesAction).toHaveBeenCalledTimes(1))
    // By name, as the dialog lists them, and not in the order of the host.
    expect(poolActions.removeVolumesAction.mock.calls[0][2]).toEqual(['ubuntu-24.04.iso', 'win11-test.qcow2'])
  })

  it('deletes the selected volumes after a confirmation that names the machines using them', async () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    fireEvent.click(within(row('win11-test.qcow2')).getByRole('checkbox'))
    fireEvent.click(within(row('ubuntu-24.04.iso')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/win11-test\.qcow2 is used by win11-dev/)).toBeTruthy()
    expect(poolActions.removeVolumesAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    const pool = previewVolumes.pool
    await waitFor(() => expect(poolActions.removeVolumesAction).toHaveBeenCalledTimes(1))
    const [hostId, poolUuid, names] = poolActions.removeVolumesAction.mock.calls[0]
    expect([hostId, poolUuid]).toEqual([pool?.hostId, pool?.uuid])
    expect(names.toSorted()).toEqual(['ubuntu-24.04.iso', 'win11-test.qcow2'])
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  })

  it('counts the volumes it could not delete in one toast and keeps them selected', async () => {
    const refused = actionError({ message: 'In use.', code: 'conflict' })
    poolActions.removeVolumesAction.mockResolvedValueOnce(actionOk([actionOk({}), refused]) as never)
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    fireEvent.click(within(row('win11-test.qcow2')).getByRole('checkbox'))
    fireEvent.click(within(row('ubuntu-24.04.iso')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
    expect(toast).toHaveBeenCalledWith({
      title: 'Some volumes could not be deleted',
      description: expect.stringMatching(/^1 succeeded, 1 failed\..*In use\./),
      variant: 'danger'
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const [deleted, failed] = poolActions.removeVolumesAction.mock.calls[0][2]
    expect(within(row(deleted)).getByRole('checkbox')).not.toBeChecked()
    expect(within(row(failed)).getByRole('checkbox')).toBeChecked()
  })

  it('deletes one volume from its row action', async () => {
    render(
      <VolumesPageClient
        data={previewVolumes}
        view='volumes'
      />,
      wrap
    )
    fireEvent.click(within(row('unreadable.img')).getByRole('button', { name: 'Delete unreadable.img' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(poolActions.removeVolumesAction).toHaveBeenCalledTimes(1))
  })

  it('says so for an empty pool', () => {
    render(
      <VolumesPageClient
        data={previewEmptyVolumes}
        view='volumes'
      />,
      wrap
    )
    expect(screen.getByText('No volumes')).toBeTruthy()
  })

  it('says that the volumes of a pool that is not running are unknown, not that there are none', () => {
    const pool = previewVolumes.pool && { ...previewVolumes.pool, state: 'inactive' as const }
    const unknown = { ...previewVolumes, pool, volumes: { ...previewVolumes.volumes, volumes: null }, users: {} }
    const { unmount } = render(<VolumesPageClient data={unknown} />, wrap)
    expect(screen.getByText('Not available')).toBeTruthy()
    expect(screen.queryByText('0 volumes')).toBeNull()
    expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled()
    unmount()

    render(
      <VolumesPageClient
        data={unknown}
        view='volumes'
      />,
      wrap
    )
    expect(screen.getByText('Volumes unknown')).toBeTruthy()
    expect(screen.queryByText('No volumes')).toBeNull()
  })

  it('notes a stale host above the last known volumes', () => {
    const stale = {
      ...previewVolumes,
      volumes: { ...previewVolumes.volumes, host: previewNetworkReads[2].list?.host ?? previewVolumes.volumes.host }
    }
    render(
      <VolumesPageClient
        data={stale}
        view='volumes'
      />,
      wrap
    )
    expect(screen.getByText(/Agent Lab 2 is unreachable\. States are from/)).toBeTruthy()
    expect(rowNames()).toHaveLength(4)
  })

  it('shows the load failure', () => {
    render(<VolumesPageClient requestId='req-1' />, wrap)
    expect(screen.getByText('Could not load the volumes')).toBeTruthy()
  })
})
