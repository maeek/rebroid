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
import { newMachineDestination, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { AddDeviceTile } from '@/shared/ui/device-frame/add-device-tile'
import { ConnectDeviceLink, connectDeviceHref } from '@/shared/ui/device-frame/connect-device-link'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import {
  defaultSort,
  isInventoryChoice,
  kindOf,
  matchesInventory,
  modelOf,
  readFilters,
  sortInventory,
  type InventoryKinds
} from './inventory-model'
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
const kindOrder = ['managed', 'external', 'vm'] as const
/** The search parameter that holds each kind's page in list view. */
const pageParams = { managed: 'page', external: 'externalPage', vm: 'vmPage' } as const
const pageKeys = new Set<string>(Object.values(pageParams))
function DeviceInventoryContent({ managed, external, externalError, virtualMachines, addable, openedAt }: Props) {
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

  const devices = useManagedInventory(managed, filters)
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
    selecting: selection.active
  })
  const kinds: InventoryKinds = { managed: devices.kind, external: externalKind, vm: machines.kind }
  const hiddenKinds = kindOrder.filter(kind => !kinds[kind].shown)
  const all = kindOrder.flatMap(kind => [...kinds[kind].all])
  const rows = useMemo(
    () => sortInventory([...devices.kind.rows, ...externalKind.rows, ...machines.kind.rows], sort, openedAt),
    [devices.kind.rows, externalKind.rows, machines.kind.rows, sort, openedAt]
  )
  const searchDevices = (searchText: string) => {
    const query = searchText.trim()
    const scope = { ...filters, query }
    return (query ? all : rows)
      .filter(device => matchesInventory(device, scope, userId))
      .map(device => {
        const model = modelOf(device)
        const href = model.href(device)
        const detail = kindOf(kinds, device).detail(device, query)
        return {
          key: href,
          href,
          title: device.name,
          artwork: model.artwork(device),
          detail: [t(`source.${device.kind}`), detail, device.id.slice(-8)].join(' · '),
          keywords: [device.id, ...model.keywords(device)].join(' ')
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
  const offered = addable.filter(kind => kind !== 'external' || externalKind.addHref)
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
  const failed = kindOrder.filter(kind => kinds[kind].failed)
  const unavailable = failed.length > 0
  const unavailableTitle = t(`unavailable.${failed.length === 1 ? failed[0] : 'all'}`)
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
      const kind = kindOf(kinds, device)
      return {
        key: device.kind + ':' + device.id,
        ratio: kind.ratio(device, screenRatios[device.id]),
        node: kind.tile(device, duplicateNames.has(device.name.toLocaleLowerCase()) ? device.id.slice(-8) : undefined)
      }
    }),
    ...(['managed', 'external'] as const).flatMap(kind => {
      const href = kinds[kind].addHref
      return href
        ? [
            {
              key: `add:${kind}`,
              ratio: 'compact' as const,
              node: (
                <AddDeviceTile
                  href={href}
                  label={t(`addTile.${kind}`)}
                />
              )
            }
          ]
        : []
    })
  ]
  const withoutChoices = (choices: Record<string, string>, omitted: string[]) =>
    Object.fromEntries(Object.entries(choices).filter(([id]) => !omitted.includes(id)))
  const sourceChoices = withoutChoices(labels.source, hiddenKinds)
  const statusChoices = withoutChoices(labels.status, kinds.vm.shown ? [] : ['paused'])
  const filterDefinitions = [
    ...(kindOrder.length - hiddenKinds.length > 1
      ? [{ label: t('filters.source.label'), param: 'source', value: filters.source, choices: sourceChoices }]
      : []),
    { label: t('filters.status.label'), param: 'status', value: filters.status, choices: statusChoices },
    ...machines.filterDefinitions,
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
            {managed.canCreate && <ImportDefinitionButton />}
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
          {kindOrder.map(kind => (
            <Fragment key={kind}>{kinds[kind].notices}</Fragment>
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
  const selectableKind = kindOrder.find(kind => kinds[kind].selectable)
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
              : kindOrder.map(kind => {
                  const sectionRows = rows.filter(device => device.kind === kind)
                  return (
                    sectionRows.length > 0 && (
                      <InventorySection
                        key={kind}
                        label={t(`sections.${kind}`)}
                        rows={sectionRows}
                        requestedPage={params.get(pageParams[kind])}
                        onPageChange={page => change(pageParams[kind], String(page))}
                        withSelection={kind === selectableKind ? selectionBar : undefined}
                        renderRow={device => kindOf(kinds, device).row(device)}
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
      {kindOrder.map(kind => (
        <Fragment key={kind}>{kinds[kind].dialogs}</Fragment>
      ))}
    </AppsListProvider>
  )
}
