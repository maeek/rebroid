'use client'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode
} from 'react'
import { IconListCheck, IconPlus } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { ImportDefinitionButton } from '@/features/applications/definition/import-definition-button'
import { GalleryChoices } from '@/features/applications/list/components/apps-gallery-toolbar'
import { AppsListBulkDialog } from '@/features/applications/list/components/apps-list-bulk-dialog'
import { AppsListProvider } from '@/features/applications/list/components/apps-list-context'
import { AppsListItem } from '@/features/applications/list/components/apps-list-item'
import { AppsSelectionActions } from '@/features/applications/list/components/apps-selection-actions'
import { useAppsListController } from '@/features/applications/list/components/use-apps-list-controller'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import {
  externalDeviceSearchArtwork,
  managedDeviceSearchArtwork,
  virtualMachineSearchArtwork
} from '@/shared/contracts/workspace-search'
import { addDeviceAction } from '@/shared/model/applications/add-device-action'
import { resolveDeviceScreenRatio, useDeviceScreenRatios } from '@/shared/model/devices/device-screen-ratio'
import { connectExternalDeviceHref, newMachineHref, newVirtualMachineHref } from '@/shared/model/machines/machine-kinds'
import {
  isVirtualMachineHostCurrent,
  toVirtualMachineListItems,
  type VirtualMachineListItem
} from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineRunning, isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DeviceGallery, DeviceGalleryTile } from '@/shared/ui/app-icon/device-gallery'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { AddDeviceTile } from '@/shared/ui/device-frame/add-device-tile'
import { ConnectDeviceLink, connectDeviceHref } from '@/shared/ui/device-frame/connect-device-link'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import {
  ConfirmVirtualMachineActionDialog,
  needsVirtualMachineConfirmation,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { AvailabilityNotice } from '../external-devices/availability-notice'
import { ExternalDeviceInventoryTile } from './external-device-tile'
import {
  deviceAction,
  packageMatch,
  matchesInventory,
  readFilters,
  defaultSort,
  isInventoryChoice,
  titleForDevice,
  type ExternalInventory
} from './inventory-model'
import { InventoryRow } from './inventory-row'
import { useInventoryText } from './inventory-text'
import { VirtualMachineInventoryRow } from './virtual-machine-row'
import { VirtualMachineInventoryTile, virtualMachineTileRatio } from './virtual-machine-tile'
import type { getAppsListPageData } from '../apps-list/page-data.server'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { VirtualMachineLifecycleAction, VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

type Props = {
  openedAt: Record<string, number>
  managed: Omit<Awaited<ReturnType<typeof getAppsListPageData>>, 'apps' | 'orchestratorError' | 'appsLoadedAt'> & {
    apps: AppGalleryItem[]
    orchestratorError: string | null
    appsLoadedAt?: number
  }
  external: ExternalInventory | null
  externalError: boolean
  virtualMachines: VirtualMachineInventory
  /** Whether the live stream keeps virtual machine states current. Previews and tests turn it off. */
  live?: boolean
}
export function DeviceInventory({ live = true, ...props }: Props) {
  return (
    <VirtualMachineEventsProvider enabled={live && props.virtualMachines.status !== 'hidden'}>
      <DeviceInventoryContent {...props} />
    </VirtualMachineEventsProvider>
  )
}
const noVirtualMachines: VirtualMachineListItem[] = []
const searchArtworkFor = (device: Parameters<typeof matchesInventory>[0]) => {
  if (device.kind === 'managed') return managedDeviceSearchArtwork(device.icon)
  if (device.kind === 'vm') return virtualMachineSearchArtwork(device.machine.icon ?? device.machine.osIcon)
  return externalDeviceSearchArtwork
}
const pageKeys = new Set(['page', 'externalPage', 'vmPage'])
function DeviceInventoryContent({ managed, external, externalError, virtualMachines, openedAt }: Props) {
  const t = useTranslations('machines')
  const queryClient = useQueryClient()
  const vmRunner = useVirtualMachineActionRunner()
  const [confirming, setConfirming] = useState<{
    item: VirtualMachineListItem
    action: ConfirmedVirtualMachineAction
  } | null>(null)
  const [vmManaging, setVmManaging] = useState(false)
  const [vmBulkRunning, setVmBulkRunning] = useState(false)
  const [vmSelectedIds, setVmSelectedIds] = useState<ReadonlySet<string>>(new Set())
  const vmReady = virtualMachines.status === 'ready' ? virtualMachines : null
  const { data: vmList } = useQuery<VirtualMachineList>({
    queryKey: virtualMachineListQueryKey,
    queryFn: ({ signal }) => readVirtualMachines(signal),
    // The live stream and the actions keep the cache current; the server's read seeds it.
    enabled: false,
    initialData: vmReady?.list,
    initialDataUpdatedAt: vmReady?.loadedAt
  })
  useEffect(() => {
    if (!vmReady) return
    const cached = queryClient.getQueryState(virtualMachineListQueryKey)
    if (!cached?.dataUpdatedAt || cached.dataUpdatedAt < vmReady.loadedAt)
      queryClient.setQueryData(virtualMachineListQueryKey, vmReady.list, { updatedAt: vmReady.loadedAt })
  }, [vmReady, queryClient])
  const vmShown = virtualMachines.status !== 'hidden'
  const liveList = vmShown ? vmList : undefined
  const vmOwnerNames = vmReady?.ownerNames
  const vmItems = useMemo(
    () => (liveList ? toVirtualMachineListItems(liveList.machines, liveList.hosts, vmOwnerNames) : noVirtualMachines),
    [liveList, vmOwnerNames]
  )
  const vmAbilities = virtualMachines.status === 'hidden' ? null : virtualMachines.abilities
  const vmUnavailable = virtualMachines.status === 'unavailable' && !liveList
  const text = useInventoryText()
  const router = useRouter()
  const [retrying, retry] = useTransition()
  const params = useSearchParams()
  const filters = useMemo(() => readFilters(params), [params])
  const gallery = params.get('view') !== 'list'
  const requestedSort = params.get('sort') ?? ''
  const sort = isInventoryChoice('sort', requestedSort) ? requestedSort : defaultSort
  const userId = managed.currentOwnerUserId
  const inventoryFilter = useCallback(
    (app: AppGalleryItem) => matchesInventory(app, filters, userId),
    [filters, userId]
  )
  const {
    allApps,
    visibleApps,
    hasApps,
    contextValue: c,
    refreshManaged,
    managedUnavailable
  } = useAppsListController({ ...managed, yourApps: managed.apps, inventoryFilter })
  const rows = useMemo(
    () =>
      [
        ...visibleApps,
        ...(external?.devices ?? []).filter(device => matchesInventory(device, filters, userId)),
        ...vmItems.filter(item => matchesInventory(item, filters, userId))
      ].sort((a, b) => {
        if (sort === 'recent') {
          const difference = (openedAt[b.id] ?? -1) - (openedAt[a.id] ?? -1)
          if (difference) return difference
        }
        if (sort === 'running' || sort === 'smart') {
          const running = (device: typeof a) => {
            if (device.kind === 'vm') return isVirtualMachineRunning(device.machine.state)
            return device.kind === 'managed' ? device.running : device.connection.state === 'ready'
          }
          const difference = Number(running(b)) - Number(running(a))
          if (difference) return difference
        }
        const comparison =
          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id)
        return sort === 'descending' ? -comparison : comparison
      }),
    [visibleApps, external, vmItems, filters, userId, sort, openedAt]
  )
  const pageSize = 30
  const screenRatios = useDeviceScreenRatios()
  const managedRows = rows.filter(device => device.kind === 'managed')
  const externalRows = rows.filter(device => device.kind === 'external')
  const vmRows = rows.filter(device => device.kind === 'vm')
  const groupPage = (key: string, count: number) => {
    // The gallery mounts only the rows near the viewport, so it shows every device on one page.
    if (gallery) return { start: 0, end: count, page: 1, total: 1, key }
    const total = Math.max(1, Math.ceil(count / pageSize))
    const page = Math.min(total, Math.max(1, Number.parseInt(params.get(key) ?? '1', 10) || 1))
    return { start: (page - 1) * pageSize, end: page * pageSize, page, total, key }
  }
  const managedPage = groupPage('page', managedRows.length)
  const externalPage = groupPage('externalPage', externalRows.length)
  const vmPage = groupPage('vmPage', vmRows.length)
  const searchDevices = (searchText: string) => {
    const query = searchText.trim()
    const scope = { ...filters, query }
    const candidates = query ? [...allApps, ...(external?.devices ?? []), ...vmItems] : rows
    return candidates
      .filter(device => matchesInventory(device, scope, userId))
      .map(device => {
        const href = titleForDevice(device)
        const detail = text.packageMatch(packageMatch(device, query)) ?? text.status(device)
        const keywords = [device.id]
        if (device.kind === 'managed') {
          keywords.push(device.apkLabel ?? '', device.apkPackageName ?? '', device.ownerDisplayName ?? '')
        }
        if (device.kind === 'vm') {
          keywords.push(device.machine.name, device.machine.note, ...device.machine.tags, device.ownerDisplayName ?? '')
        }
        return {
          key: href,
          href,
          title: device.name,
          artwork: searchArtworkFor(device),
          detail: [text.source(device.kind), detail, device.id.slice(-8)].join(' · '),
          keywords: keywords.join(' ')
        }
      })
  }
  const change = (name: string, value: string) => {
    const url = new URL(window.location.href)
    if (
      !value ||
      value === 'all' ||
      (name === 'sort' && value === defaultSort) ||
      (name === 'view' && value === 'gallery') ||
      (pageKeys.has(name) && value === '1')
    )
      url.searchParams.delete(name)
    else url.searchParams.set(name, value)
    if (!pageKeys.has(name)) for (const key of pageKeys) url.searchParams.delete(key)
    window.history.replaceState({ deviceInventoryScroll: 0 }, '', url)
  }
  useLayoutEffect(() => {
    const state = window.history.state as { deviceInventoryScroll?: unknown } | null
    const saved = state?.deviceInventoryScroll
    if (typeof saved === 'number' && saved > 0) window.scrollTo(0, saved)
  }, [])
  const access = {
    userId,
    canStart: managed.canStart,
    canEnroll: external?.canEnroll === true,
    canConnect: external?.canConnect === true,
    externalEnabled: external?.availability.enabled === true
  }
  const canConnectMore = access.canEnroll && access.externalEnabled && !externalError
  const canCreateVirtualMachines = virtualMachines.status !== 'hidden' && virtualMachines.abilities.create
  const add = addDeviceAction(managed.canCreate, canConnectMore, canCreateVirtualMachines)
  const retryInventory = () =>
    retry(async () => {
      router.refresh()
      if (managedUnavailable) await refreshManaged()
    })
  const retryButton = (
    <Button
      size='sm'
      variant='outline'
      disabled={retrying}
      onClick={retryInventory}
    >
      {retrying ? t('retrying') : t('retry')}
    </Button>
  )
  const failures = [managedUnavailable, externalError, vmUnavailable].filter(Boolean).length
  const unavailable = failures > 0
  let unavailableTitle = t('unavailable.external')
  if (failures > 1) unavailableTitle = t('unavailable.all')
  else if (managedUnavailable) unavailableTitle = t('unavailable.managed')
  else if (vmUnavailable) unavailableTitle = t('unavailable.vm')
  const hasInventory = hasApps || (external?.devices.length ?? 0) > 0 || vmItems.length > 0
  const firstUse = !hasInventory && !unavailable
  let emptyDescription = t('empty.description')
  if (add?.href === newMachineHref) emptyDescription = t('empty.descriptionAny')
  else if (add?.href === newVirtualMachineHref) emptyDescription = t('empty.descriptionVirtualMachine')
  else if (add && add.href !== connectExternalDeviceHref) emptyDescription = t('empty.descriptionManaged')
  else if (add) emptyDescription = t('empty.descriptionExternal')
  const resetFilters = (includeSearch = false) => {
    const url = new URL(window.location.href)
    for (const key of ['source', 'status', 'owner', 'host', 'tag', 'sort', ...pageKeys]) url.searchParams.delete(key)
    if (includeSearch) url.searchParams.delete('q')
    window.history.replaceState(null, '', url)
  }
  const duplicateNames = new Set<string>()
  const namesSeen = new Set<string>()
  for (const device of rows) {
    const folded = device.name.toLocaleLowerCase()
    if (namesSeen.has(folded)) duplicateNames.add(folded)
    namesSeen.add(folded)
  }
  const managing = c.isManaging || vmManaging
  const vmBulkWorking = vmBulkRunning
  const vmTarget = (item: VirtualMachineListItem) => ({ hostId: item.machine.hostId, uuid: item.machine.uuid })
  const requestVmAction = (item: VirtualMachineListItem, action: VirtualMachineLifecycleAction) => {
    if (needsVirtualMachineConfirmation(action)) setConfirming({ item, action })
    else void vmRunner.run(vmTarget(item), action)
  }
  const toggleVmSelected = (id: string) =>
    setVmSelectedIds(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const startVmManaging = (id?: string) => {
    setVmSelectedIds(new Set(id ? [id] : []))
    setVmManaging(true)
    c.startManaging()
  }
  const exitManaging = () => {
    c.exitManageMode()
    setVmManaging(false)
    setVmSelectedIds(new Set())
  }
  // The managed selection ends on its own after a bulk action; the machine selection ends with it.
  const wasManaging = useRef(false)
  useEffect(() => {
    if (wasManaging.current && !c.isManaging) {
      setVmManaging(false)
      setVmSelectedIds(new Set())
    }
    wasManaging.current = c.isManaging
  }, [c.isManaging])
  const vmSelected = vmRows.filter(item => vmSelectedIds.has(item.id))
  const vmOnHost = (item: VirtualMachineListItem) => isVirtualMachineHostCurrent(item.host)
  const vmStartable = vmAbilities?.start
    ? vmSelected.filter(item => vmOnHost(item) && isVirtualMachineOff(item.machine.state))
    : []
  const vmShutdownable = vmAbilities?.stop
    ? vmSelected.filter(item => vmOnHost(item) && isVirtualMachineRunning(item.machine.state))
    : []
  const runVmBulk = async (action: 'start' | 'shutdown', items: VirtualMachineListItem[]) => {
    if (items.length === 0 || vmBulkRunning) return
    setVmBulkRunning(true)
    try {
      const results = await Promise.allSettled(items.map(item => vmRunner.run(vmTarget(item), action)))
      const failed = items.filter((_, index) => {
        const result = results[index]
        return result.status === 'rejected' || !result.value.ok
      })
      setVmSelectedIds(new Set(failed.map(item => item.id)))
      if (failed.length === 0 && c.selectionCount === 0) exitManaging()
    } finally {
      setVmBulkRunning(false)
    }
  }
  const machineSelection =
    vmAbilities && vmRows.length > 0
      ? {
          canStart: vmAbilities.start,
          canShutdown: vmAbilities.stop,
          startableCount: vmStartable.length,
          shutdownableCount: vmShutdownable.length,
          selectionCount: vmSelected.length,
          allSelected: vmSelected.length === vmRows.length,
          working: vmBulkRunning,
          onStart: () => void runVmBulk('start', vmStartable),
          onShutdown: () => void runVmBulk('shutdown', vmShutdownable),
          onSelectAll: () => setVmSelectedIds(new Set(vmRows.map(item => item.id))),
          onClear: () => setVmSelectedIds(new Set())
        }
      : undefined
  const renderDevice = (device: (typeof rows)[number]) => {
    const owned = device.ownerUserId === userId
    const primary = deviceAction(device, access)
    const identifier = duplicateNames.has(device.name.toLocaleLowerCase()) ? device.id.slice(-8) : undefined
    if (device.kind === 'vm' && vmAbilities) {
      const target = vmTarget(device)
      const selection = managing
        ? { selected: vmSelectedIds.has(device.id), onToggle: () => toggleVmSelected(device.id) }
        : undefined
      const props = {
        item: device,
        abilities: vmAbilities,
        busy: vmRunner.pending(target) !== undefined || vmBulkWorking,
        shuttingDown: vmRunner.shutdownInFlight(target),
        selection,
        onAction: (action: VirtualMachineLifecycleAction) => requestVmAction(device, action)
      }
      if (!gallery)
        return (
          <VirtualMachineInventoryRow
            key={device.id}
            showOwner={managed.canFilterByOwner}
            {...props}
          />
        )
      return (
        <VirtualMachineInventoryTile
          key={device.id}
          identifier={identifier}
          onSelect={vmAbilities.start || vmAbilities.stop ? () => startVmManaging(device.id) : undefined}
          {...props}
        />
      )
    }
    if (device.kind === 'vm') return null
    if (!gallery)
      return (
        <InventoryRow
          key={device.kind + device.id}
          device={device}
          query={filters.query}
          access={access}
          canDelete={managed.canDelete}
          canStop={managed.canStop}
          canClone={managed.canCreate}
        />
      )
    if (device.kind === 'external')
      return (
        <ExternalDeviceInventoryTile
          key={device.id + ':' + (device.connection.attachmentId ?? '')}
          device={device}
          canUse={owned && access.canConnect && access.externalEnabled}
          canPreview={!!external?.canPreview}
          identifier={identifier}
          primaryAction={primary.href ? { label: text.action(primary.action), href: primary.href } : undefined}
          inactive={managing}
        />
      )
    const match = text.packageMatch(packageMatch(device, filters.query))
    return (
      <DeviceGalleryTile key={'managed:' + device.id}>
        <AppsListItem
          liveScreenHref={primary.action === 'openLiveScreen' ? primary.href : null}
          app={device}
          detail={
            identifier ? [device.apkLabel ?? device.apkPackageName, identifier].filter(Boolean).join(' · ') : undefined
          }
          showOwner={!owned}
          canClone={managed.canCreate && !owned}
          canStart={owned && managed.canStart}
          canStop={owned && managed.canStop}
          canDelete={managed.canDelete}
          canViewSnapshot={owned && managed.canViewSnapshots}
        />
        {match && (
          <p
            className='w-0 min-w-full truncate px-1.5 text-center text-xs text-foreground-muted'
            title={match}
          >
            {match}
          </p>
        )}
      </DeviceGalleryTile>
    )
  }
  const galleryItems = (devices: typeof rows) =>
    devices.map(device => ({
      key: device.kind + ':' + device.id,
      ratio:
        device.kind === 'vm'
          ? virtualMachineTileRatio
          : resolveDeviceScreenRatio(
              screenRatios[device.id],
              device.kind === 'managed' ? device.displaySize : device.connection.displaySize
            ),
      node: renderDevice(device)
    }))
  const pagination = (label: string, { page, total, key }: typeof managedPage) =>
    total > 1 && (
      <nav
        aria-label={t('pagination.label', { section: label })}
        className='flex items-center justify-end gap-3 text-sm'
      >
        <Button
          size='sm'
          variant='secondary'
          disabled={page === 1}
          onClick={() => change(key, String(page - 1))}
        >
          {t('pagination.previous')}
        </Button>
        {t('pagination.page', { page, total })}
        <Button
          size='sm'
          variant='secondary'
          disabled={page === total}
          onClick={() => change(key, String(page + 1))}
        >
          {t('pagination.next')}
        </Button>
      </nav>
    )
  const hostChoices = {
    all: t('filters.host.all'),
    ...Object.fromEntries((liveList?.hosts ?? []).map(host => [host.hostId, host.name]))
  }
  const tagChoices = {
    all: t('filters.tag.all'),
    ...Object.fromEntries([...new Set(vmItems.flatMap(item => item.machine.tags))].sort().map(tag => [tag, tag]))
  }
  const withoutChoices = (choices: Record<string, string>, omitted: string[]) =>
    Object.fromEntries(Object.entries(choices).filter(([id]) => !omitted.includes(id)))
  const sourceChoices = withoutChoices(text.choices.source, [
    ...(external || externalError ? [] : ['external']),
    ...(vmShown ? [] : ['vm'])
  ])
  const statusChoices = withoutChoices(text.choices.status, vmShown ? [] : ['paused'])
  const filterDefinitions = [
    ...(external || externalError || vmShown
      ? [{ label: t('filters.source.label'), param: 'source', value: filters.source, choices: sourceChoices }]
      : []),
    { label: t('filters.status.label'), param: 'status', value: filters.status, choices: statusChoices },
    ...(vmItems.length > 0
      ? [
          { label: t('filters.host.label'), param: 'host', value: filters.host, choices: hostChoices },
          ...(Object.keys(tagChoices).length > 1
            ? [{ label: t('filters.tag.label'), param: 'tag', value: filters.tag, choices: tagChoices }]
            : [])
        ]
      : []),
    ...(managed.canFilterByOwner
      ? [{ label: t('filters.owner.label'), param: 'owner', value: filters.owner, choices: text.choices.owner }]
      : []),
    { label: t('filters.sort.label'), param: 'sort', value: sort, choices: text.choices.sort },
    { label: t('filters.view.label'), param: 'view', value: gallery ? 'gallery' : 'list', choices: text.choices.view }
  ]
  const renderPage = (toolbar: ReactNode, results: ReactNode) => (
    <StandardPage>
      <PageHeader
        section={{ label: t('title') }}
        compact
        title={t('title')}
        subtitle={
          hasInventory && (
            <p role='status'>
              {unavailable ? t('countAvailable', { count: rows.length }) : t('count', { count: rows.length })}
            </p>
          )
        }
        breadcrumbTools={toolbar}
        actions={
          <>
            {managed.canCreate && <ImportDefinitionButton />}
            {add && (
              <Button asChild>
                {add.href === connectDeviceHref ? (
                  <ConnectDeviceLink>
                    <IconPlus aria-hidden />
                    {text.addDevice(add)}
                  </ConnectDeviceLink>
                ) : (
                  <Link href={add.href}>
                    <IconPlus aria-hidden />
                    {text.addDevice(add)}
                  </Link>
                )}
              </Button>
            )}
          </>
        }
      />
      <PageContent>
        <div
          className='grid gap-5'
          onClickCapture={event => {
            if (event.target instanceof Element && event.target.closest('a[href]'))
              window.history.replaceState({ deviceInventoryScroll: window.scrollY }, '')
          }}
        >
          {unavailable &&
            (hasInventory ? (
              <Notice
                tone='warning'
                title={failures > 1 ? t('unavailable.refreshFailed') : unavailableTitle}
                description={t('unavailable.partialDescription')}
                actions={retryButton}
              />
            ) : (
              <StateView
                scope='grid'
                kind='unavailable'
                headingLevel={2}
                title={unavailableTitle}
                description={t('unavailable.description')}
                actions={[
                  { label: t('retry'), pending: retrying, pendingLabel: t('retrying'), onClick: retryInventory }
                ]}
              />
            ))}
          {external?.availability.status && external.availability.status !== 'available' && (
            <AvailabilityNotice
              status={external.availability.status}
              administrator={external.administrator}
            />
          )}
          {vmShown && <HostReadStatusNotices hosts={liveList?.hosts ?? []} />}
          {firstUse && (
            <StateView
              scope='grid'
              kind='empty'
              headingLevel={2}
              artwork='inventory'
              artworkSize='page'
              title={t('empty.title')}
              description={emptyDescription}
            />
          )}
          {results}
        </div>
      </PageContent>
    </StandardPage>
  )
  const canSelectManaged = managedRows.length > 0 && (managed.canStart || managed.canStop || managed.canDelete)
  const canSelectVms = vmRows.length > 0 && !!vmAbilities && (vmAbilities.start || vmAbilities.stop)
  const canSelect = canSelectManaged || canSelectVms
  const selectionBar = (heading: ReactNode) => (
    <DataGridSelectionBar
      active={managing}
      count={c.selectionCount + vmSelected.length}
      heading={heading}
      idle={null}
      toggle={
        <Button
          variant={managing ? 'ghost' : 'outline'}
          size='sm'
          aria-label={managing ? t('selection.done') : t('selection.selectMachines')}
          aria-pressed={managing}
          disabled={c.isBulkWorking || vmBulkRunning}
          onClick={managing ? exitManaging : () => startVmManaging()}
        >
          {!managing && <IconListCheck aria-hidden />}
          {managing ? t('selection.done') : t('selection.select')}
        </Button>
      }
    >
      <AppsSelectionActions machines={machineSelection} />
    </DataGridSelectionBar>
  )
  return (
    <AppsListProvider value={c}>
      {hasInventory ? (
        <DataGridWorkspace
          renderPage={renderPage}
          search={{
            value: params.get('q') ?? '',
            items: searchDevices,
            placeholder: t('search.placeholder'),
            label: t('search.label'),
            scope: 'devices',
            onChange: value => change('q', value),
            onSubmit: value => change('q', value)
          }}
          filter={{
            button: { label: t('filters.button') },
            title: t('filters.title'),
            description: t('filters.description'),
            content: filterDefinitions.map(filter => (
              <GalleryChoices
                key={filter.param}
                label={filter.label}
                value={filter.value}
                choices={filter.choices as Record<string, string>}
                disabled={false}
                onChange={value => change(filter.param, value)}
              />
            )),
            active: filterDefinitions
              .filter(filter => filter.value !== 'all' && filter.param !== 'sort' && filter.param !== 'view')
              .map(filter => ({
                id: filter.param,
                label: filter.label,
                value: (filter.choices as Record<string, string>)[filter.value] ?? filter.value,
                onRemove: () => change(filter.param, 'all')
              })),
            onReset: () => resetFilters()
          }}
          refresh={
            <PlatformPageRefreshButton
              label={t('refresh')}
              isRefreshing={retrying}
              refreshResult={{ version: managed, succeeded: !managed.orchestratorError && !externalError }}
              onRefresh={() => retry(() => router.refresh())}
            />
          }
          toolbarLayout='compact'
        >
          <div
            aria-label={t('results')}
            role='region'
            className='grid min-w-0 gap-7'
          >
            {gallery && (rows.length > 0 || managed.canCreate || canConnectMore) && (
              <section
                aria-label={t('title')}
                className='@container/gallery grid min-w-0 gap-3'
              >
                <h2 className='sr-only'>{t('allDevices')}</h2>
                {canSelect && <div className='flex min-w-0'>{selectionBar(null)}</div>}
                <DeviceGallery
                  label={t('title')}
                  pack={sort === 'smart'}
                  items={[
                    ...galleryItems(rows),
                    ...(managed.canCreate
                      ? [
                          {
                            key: 'add:managed',
                            ratio: 'compact' as const,
                            node: (
                              <AddDeviceTile
                                href='/machines/new/android'
                                label={t('addTile.managed')}
                              />
                            )
                          }
                        ]
                      : []),
                    ...(canConnectMore
                      ? [
                          {
                            key: 'add:external',
                            ratio: 'compact' as const,
                            node: (
                              <AddDeviceTile
                                href={connectDeviceHref}
                                label={t('addTile.external')}
                              />
                            )
                          }
                        ]
                      : [])
                  ]}
                />
              </section>
            )}
            {!gallery && managedRows.length > 0 && (
              <section
                aria-label={t('sections.managed')}
                className='grid min-w-0 gap-3'
              >
                {canSelectManaged ? (
                  selectionBar(<h2 className='font-medium'>{t('sections.managed')}</h2>)
                ) : (
                  <h2 className='font-medium'>{t('sections.managed')}</h2>
                )}
                <ul className='divide-y divide-surface-border rounded-panel border border-surface-border bg-surface-panel'>
                  {managedRows.slice(managedPage.start, managedPage.end).map(renderDevice)}
                </ul>
                {pagination(t('sections.managed'), managedPage)}
              </section>
            )}
            {!gallery && externalRows.length > 0 && (
              <section
                aria-label={t('sections.external')}
                className='grid min-w-0 gap-3'
              >
                <h2 className='font-medium'>{t('sections.external')}</h2>
                <ul
                  aria-label={t('sections.external')}
                  className='divide-y divide-surface-border rounded-panel border border-surface-border bg-surface-panel'
                >
                  {externalRows.slice(externalPage.start, externalPage.end).map(renderDevice)}
                </ul>
                {pagination(t('sections.external'), externalPage)}
              </section>
            )}
            {!gallery && vmRows.length > 0 && (
              <section
                aria-label={t('sections.vm')}
                className='grid min-w-0 gap-3'
              >
                {canSelectVms && !canSelectManaged ? (
                  selectionBar(<h2 className='font-medium'>{t('sections.vm')}</h2>)
                ) : (
                  <h2 className='font-medium'>{t('sections.vm')}</h2>
                )}
                <ul
                  aria-label={t('sections.vm')}
                  className='divide-y divide-surface-border rounded-panel border border-surface-border bg-surface-panel'
                >
                  {vmRows.slice(vmPage.start, vmPage.end).map(renderDevice)}
                </ul>
                {pagination(t('sections.vm'), vmPage)}
              </section>
            )}
            {!rows.length && (
              <StateView
                scope='grid'
                kind='no-results'
                artwork='search'
                artworkSize='panel'
                headingLevel={2}
                title={unavailable ? t('noResults.titleAvailable') : t('noResults.title')}
                description={t('noResults.description')}
                actions={[{ label: t('noResults.clear'), onClick: () => resetFilters(true), variant: 'ghost' }]}
              />
            )}
          </div>
        </DataGridWorkspace>
      ) : (
        renderPage(null, null)
      )}
      <AppsListBulkDialog />
      <ConfirmVirtualMachineActionDialog
        action={confirming?.action ?? null}
        machineName={confirming?.item.name ?? ''}
        pending={confirming ? vmRunner.pending(vmTarget(confirming.item)) !== undefined : false}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => {
          if (!confirming) return
          const { item } = confirming
          void vmRunner.run(vmTarget(item), action).then(() => setConfirming(null))
        }}
      />
    </AppsListProvider>
  )
}
