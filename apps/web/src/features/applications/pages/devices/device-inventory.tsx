'use client'
import { Fragment, useLayoutEffect, useMemo, useTransition, type ReactNode } from 'react'
import { IconListCheck, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { ImportDefinitionButton } from '@/features/applications/definition/import-definition-button'
import { GalleryChoices } from '@/features/applications/list/components/apps-gallery-toolbar'
import { AppsListProvider } from '@/features/applications/list/components/apps-list-context'
import { AppsSelectionActions } from '@/features/applications/list/components/apps-selection-actions'
import { useDeviceScreenRatios } from '@/shared/model/devices/device-screen-ratio'
import {
  defaultSort,
  isInventoryChoice,
  matchesInventory,
  readFilters,
  sortInventory,
  type InventoryDevice,
  type InventoryFilterDefinition,
  type InventoryKind
} from '@/shared/model/machines/machine-inventory'
import { newMachineDestination, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { AddDeviceTile } from '@/shared/ui/device-frame/add-device-tile'
import { ConnectDeviceLink, connectDeviceHref } from '@/shared/ui/device-frame/connect-device-link'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { InventorySection } from './inventory-section'
import { useInventoryChoices } from './inventory-text'
import { useExternalInventory, type ExternalInventory } from './use-external-inventory'
import { useInventorySelection } from './use-inventory-selection'
import { useManagedInventory, type ManagedInventory } from './use-managed-inventory'
import { useVirtualMachineInventory } from './use-virtual-machine-inventory'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

type Props = {
  openedAt: Record<string, number>
  managed: ManagedInventory
  external: ExternalInventory | null
  externalError: boolean
  virtualMachines: VirtualMachineInventory
  /** The kinds of machine the account may add. */
  addable: MachineKindId[]
}
export function DeviceInventory({ managed, external, externalError, virtualMachines, addable, openedAt }: Props) {
  const t = useTranslations('machines')
  const labels = useInventoryChoices()
  const router = useRouter()
  const [retrying, retry] = useTransition()
  const params = useSearchParams()
  const filters = useMemo(() => readFilters(params), [params])
  const gallery = params.get('view') !== 'list'
  const requestedSort = params.get('sort') ?? ''
  const sort = isInventoryChoice('sort', requestedSort) ? requestedSort : defaultSort
  const userId = managed.currentOwnerUserId
  const screenRatios = useDeviceScreenRatios()

  const offered = addable.filter(kind => kind !== 'external' || external?.availability.enabled)
  const mayAddAndroid = offered.includes('android')
  const devices = useManagedInventory(managed, filters, mayAddAndroid)
  const selection = useInventorySelection(devices.context)
  const machines = useVirtualMachineInventory({
    inventory: virtualMachines,
    filters,
    userId,
    showOwner: managed.canFilterByOwner,
    selection
  })
  const externalKind = useExternalInventory({
    inventory: external,
    failed: externalError,
    filters,
    userId,
    selecting: selection.active,
    mayAdd: offered.includes('external')
  })
  const kinds: InventoryKind<InventoryDevice>[] = [devices.kind, externalKind, machines.kind]
  const kindById = Object.fromEntries(kinds.map(kind => [kind.id, kind]))
  const pageKeys = new Set(kinds.map(kind => kind.pageParam))
  const all = kinds.flatMap(kind => kind.all)
  const rows = sortInventory(
    kinds.flatMap(kind => kind.rows),
    sort,
    openedAt,
    device => kindById[device.kind].model.running(device)
  )
  const searchDevices = (searchText: string) => {
    const query = searchText.trim()
    const scope = { ...filters, query }
    return (query ? all : rows)
      .filter(device => matchesInventory(device, kindById[device.kind].model, scope, userId))
      .map(device => {
        const kind = kindById[device.kind]
        const href = kind.model.href(device)
        const detail = kind.detail(device, query)
        return {
          key: href,
          href,
          title: device.name,
          artwork: kind.model.artwork(device),
          detail: [t(`source.${device.kind}`), detail, device.id.slice(-8)].join(' · '),
          keywords: [device.id, ...kind.model.keywords(device)].join(' ')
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
  const addHref = newMachineDestination(offered)
  const addKind = offered.length === 1 ? offered[0] : 'any'
  const retryInventory = () =>
    retry(async () => {
      router.refresh()
      if (devices.kind.failed) await devices.refetch()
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
  const failed = kinds.filter(kind => kind.failed)
  const unavailable = failed.length > 0
  const unavailableTitle = t(`unavailable.${failed.length === 1 ? failed[0].id : 'all'}`)
  const hasInventory = all.length > 0
  const firstUse = !hasInventory && !unavailable
  const emptyDescription = addHref ? t(`empty.add.${addKind}`) : t('empty.description')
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
  const galleryItems = [
    ...rows.map(device => {
      const kind = kindById[device.kind]
      return {
        key: device.kind + ':' + device.id,
        ratio: kind.ratio(device, screenRatios[device.id]),
        node: kind.tile(device, duplicateNames.has(device.name.toLocaleLowerCase()) ? device.id.slice(-8) : undefined)
      }
    }),
    ...kinds.flatMap(({ id, addTile }) =>
      addTile
        ? {
            key: `add:${id}`,
            ratio: 'compact' as const,
            node: (
              <AddDeviceTile
                href={addTile.href}
                label={t(`addTile.${addTile.labelKey}`)}
              />
            )
          }
        : []
    )
  ]
  const shownKinds = kinds.filter(kind => kind.shown)
  const sourceChoices = {
    all: t('filters.source.all'),
    ...Object.fromEntries(shownKinds.map(({ id }) => [id, t(`filters.source.${id}`)]))
  }
  const statusesOf = (list: typeof kinds) => new Set<string>(list.flatMap(kind => kind.statusChoices ?? []))
  const kindStatuses = statusesOf(kinds)
  const shownStatuses = statusesOf(shownKinds)
  const statusChoices = Object.fromEntries(
    Object.entries(labels.status).filter(([status]) => !kindStatuses.has(status) || shownStatuses.has(status))
  )
  const filterDefinitions: InventoryFilterDefinition[] = [
    ...(shownKinds.length > 1
      ? [{ label: t('filters.source.label'), param: 'source', value: filters.source, choices: sourceChoices }]
      : []),
    { label: t('filters.status.label'), param: 'status', value: filters.status, choices: statusChoices },
    ...kinds.flatMap(kind => kind.filterDefinitions ?? []),
    ...(managed.canFilterByOwner
      ? [{ label: t('filters.owner.label'), param: 'owner', value: filters.owner, choices: labels.owner }]
      : []),
    { label: t('filters.sort.label'), param: 'sort', value: sort, choices: labels.sort },
    { label: t('filters.view.label'), param: 'view', value: gallery ? 'gallery' : 'list', choices: labels.view }
  ]
  const renderPage = (toolbar: ReactNode, results: ReactNode) => (
    <StandardPage>
      <PageHeader
        page='/machines'
        compact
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
            {mayAddAndroid && <ImportDefinitionButton />}
            {addHref && (
              <Button asChild>
                {addHref === connectDeviceHref ? (
                  <ConnectDeviceLink>
                    <IconPlus aria-hidden />
                    {t(`add.${addKind}`)}
                  </ConnectDeviceLink>
                ) : (
                  <Link href={addHref}>
                    <IconPlus aria-hidden />
                    {t(`add.${addKind}`)}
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
                title={failed.length > 1 ? t('unavailable.refreshFailed') : unavailableTitle}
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
          {kinds.map(kind => (
            <Fragment key={kind.id}>{kind.notices}</Fragment>
          ))}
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
  const selectableKind = kinds.find(kind => kind.selectable)
  const selectionBar = (heading: ReactNode) => (
    <DataGridSelectionBar
      active={selection.active}
      count={selection.deviceCount + machines.selectedCount}
      heading={heading}
      idle={null}
      toggle={
        <Button
          variant={selection.active ? 'ghost' : 'outline'}
          size='sm'
          aria-label={selection.active ? t('selection.done') : t('selection.selectMachines')}
          aria-pressed={selection.active}
          disabled={devices.context.isBulkWorking || machines.working}
          onClick={selection.active ? selection.end : () => selection.start()}
        >
          {!selection.active && <IconListCheck aria-hidden />}
          {selection.active ? t('selection.done') : t('selection.select')}
        </Button>
      }
    >
      <AppsSelectionActions machines={machines.selectionActions} />
    </DataGridSelectionBar>
  )
  return (
    <AppsListProvider value={devices.context}>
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
                choices={filter.choices}
                disabled={false}
                onChange={value => change(filter.param, value)}
              />
            )),
            active: filterDefinitions
              .filter(filter => filter.value !== 'all' && filter.param !== 'sort' && filter.param !== 'view')
              .map(filter => ({
                id: filter.param,
                label: filter.label,
                value: filter.choices[filter.value] ?? filter.value,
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
            {gallery
              ? galleryItems.length > 0 && (
                  <section
                    aria-label={t('title')}
                    className='@container/gallery grid min-w-0 gap-3'
                  >
                    <h2 className='sr-only'>{t('allDevices')}</h2>
                    {selectableKind && <div className='flex min-w-0'>{selectionBar(null)}</div>}
                    <DeviceGallery
                      label={t('title')}
                      pack={sort === 'smart'}
                      items={galleryItems}
                    />
                  </section>
                )
              : kinds.map(kind => {
                  const sectionRows = rows.filter(device => device.kind === kind.id)
                  return (
                    sectionRows.length > 0 && (
                      <InventorySection
                        key={kind.id}
                        label={t(`sections.${kind.id}`)}
                        rows={sectionRows}
                        requestedPage={params.get(kind.pageParam)}
                        onPageChange={page => change(kind.pageParam, String(page))}
                        withSelection={kind === selectableKind ? selectionBar : undefined}
                        renderRow={device => kind.row(device)}
                      />
                    )
                  )
                })}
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
      {kinds.map(kind => (
        <Fragment key={kind.id}>{kind.dialogs}</Fragment>
      ))}
    </AppsListProvider>
  )
}
