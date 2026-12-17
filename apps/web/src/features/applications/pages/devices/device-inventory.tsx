'use client'
import { useCallback, useLayoutEffect, useMemo, useTransition, type ReactNode } from 'react'
import { IconListCheck, IconPlus } from '@tabler/icons-react'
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
import { managedDeviceSearchArtwork, externalDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import { addDeviceAction } from '@/shared/model/applications/add-device-action'
import { resolveDeviceScreenRatio, useDeviceScreenRatios } from '@/shared/model/devices/device-screen-ratio'
import { connectExternalDeviceHref, newMachineHref } from '@/shared/model/machines/machine-kinds'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DeviceGallery, DeviceGalleryTile } from '@/shared/ui/app-icon/device-gallery'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { AddDeviceTile } from '@/shared/ui/device-frame/add-device-tile'
import { ConnectDeviceLink, connectDeviceHref } from '@/shared/ui/device-frame/connect-device-link'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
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
import type { getAppsListPageData } from '../apps-list/page-data.server'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

type Props = {
  openedAt: Record<string, number>
  managed: Omit<Awaited<ReturnType<typeof getAppsListPageData>>, 'apps' | 'orchestratorError' | 'appsLoadedAt'> & {
    apps: AppGalleryItem[]
    orchestratorError: string | null
    appsLoadedAt?: number
  }
  external: ExternalInventory | null
  externalError: boolean
}
export function DeviceInventory({ managed, external, externalError, openedAt }: Props) {
  const t = useTranslations('applications.devices')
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
      [...visibleApps, ...(external?.devices ?? []).filter(device => matchesInventory(device, filters, userId))].sort(
        (a, b) => {
          if (sort === 'recent') {
            const difference = (openedAt[b.id] ?? -1) - (openedAt[a.id] ?? -1)
            if (difference) return difference
          }
          if (sort === 'running' || sort === 'smart') {
            const running = (device: typeof a) =>
              device.kind === 'managed' ? device.running : device.connection.state === 'ready'
            const difference = Number(running(b)) - Number(running(a))
            if (difference) return difference
          }
          const comparison =
            a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id)
          return sort === 'descending' ? -comparison : comparison
        }
      ),
    [visibleApps, external, filters, userId, sort, openedAt]
  )
  const pageSize = 30
  const screenRatios = useDeviceScreenRatios()
  const managedRows = rows.filter(device => device.kind === 'managed')
  const externalRows = rows.filter(device => device.kind === 'external')
  const groupPage = (key: string, count: number) => {
    // The gallery mounts only the rows near the viewport, so it shows every device on one page.
    if (gallery) return { start: 0, end: count, page: 1, total: 1, key }
    const total = Math.max(1, Math.ceil(count / pageSize))
    const page = Math.min(total, Math.max(1, Number.parseInt(params.get(key) ?? '1', 10) || 1))
    return { start: (page - 1) * pageSize, end: page * pageSize, page, total, key }
  }
  const managedPage = groupPage('page', managedRows.length)
  const externalPage = groupPage('externalPage', externalRows.length)
  const searchDevices = (searchText: string) => {
    const query = searchText.trim()
    const scope = { ...filters, query }
    const candidates = query ? [...allApps, ...(external?.devices ?? [])] : rows
    return candidates
      .filter(device => matchesInventory(device, scope, userId))
      .map(device => {
        const href = titleForDevice(device)
        const detail = text.packageMatch(packageMatch(device, query)) ?? text.status(device)
        const keywords = [device.id]
        if (device.kind === 'managed') {
          keywords.push(device.apkLabel ?? '', device.apkPackageName ?? '', device.ownerDisplayName ?? '')
        }
        return {
          key: href,
          href,
          title: device.name,
          artwork: device.kind === 'managed' ? managedDeviceSearchArtwork(device.icon) : externalDeviceSearchArtwork,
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
      ((name === 'page' || name === 'externalPage') && value === '1')
    )
      url.searchParams.delete(name)
    else url.searchParams.set(name, value)
    if (name !== 'page' && name !== 'externalPage') {
      url.searchParams.delete('page')
      url.searchParams.delete('externalPage')
    }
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
  const add = addDeviceAction(managed.canCreate, canConnectMore)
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
  const unavailable = managedUnavailable || externalError
  let unavailableTitle = t('unavailable.external')
  if (managedUnavailable) unavailableTitle = externalError ? t('unavailable.all') : t('unavailable.managed')
  const hasInventory = hasApps || (external?.devices.length ?? 0) > 0
  const firstUse = !hasInventory && !unavailable
  let emptyDescription = t('empty.description')
  if (add?.href === newMachineHref) emptyDescription = t('empty.descriptionAny')
  else if (add && add.href !== connectExternalDeviceHref) emptyDescription = t('empty.descriptionManaged')
  else if (add) emptyDescription = t('empty.descriptionExternal')
  const resetFilters = (includeSearch = false) => {
    const url = new URL(window.location.href)
    for (const key of ['source', 'status', 'owner', 'sort', 'page', 'externalPage']) url.searchParams.delete(key)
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
  const renderDevice = (device: (typeof rows)[number]) => {
    const owned = device.ownerUserId === userId
    const primary = deviceAction(device, access)
    const identifier = duplicateNames.has(device.name.toLocaleLowerCase()) ? device.id.slice(-8) : undefined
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
          inactive={c.isManaging}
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
      ratio: resolveDeviceScreenRatio(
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
  const filterDefinitions = [
    ...(external || externalError
      ? [{ label: t('filters.source.label'), param: 'source', value: filters.source, choices: text.choices.source }]
      : []),
    { label: t('filters.status.label'), param: 'status', value: filters.status, choices: text.choices.status },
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
                title={managedUnavailable && externalError ? t('unavailable.refreshFailed') : unavailableTitle}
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
  const canSelect = managedRows.length > 0 && (managed.canStart || managed.canStop || managed.canDelete)
  const selectionBar = (heading: ReactNode) => (
    <DataGridSelectionBar
      active={c.isManaging}
      count={c.selectionCount}
      heading={heading}
      idle={null}
      toggle={
        <Button
          variant={c.isManaging ? 'ghost' : 'outline'}
          size='sm'
          aria-label={c.isManaging ? t('selection.done') : t('selection.selectManaged')}
          aria-pressed={c.isManaging}
          disabled={c.isBulkWorking}
          onClick={c.isManaging ? c.exitManageMode : () => c.startManaging()}
        >
          {!c.isManaging && <IconListCheck aria-hidden />}
          {c.isManaging ? t('selection.done') : t('selection.select')}
        </Button>
      }
    >
      <AppsSelectionActions />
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
                {canSelect ? (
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
    </AppsListProvider>
  )
}
