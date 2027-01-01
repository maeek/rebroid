'use client'
import { Fragment, useLayoutEffect, useMemo, useTransition, type ReactNode } from 'react'
import { IconCheck, IconListCheck, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { useDeviceScreenRatios } from '@/shared/model/devices/device-screen-ratio'
import {
  defaultSort,
  isInventoryChoice,
  matchesInventory,
  readFilters,
  sortInventory,
  type InventoryDevice,
  type InventoryFilterDefinition,
  type InventoryKind,
  type InventorySelection
} from '@/shared/model/machines/machine-inventory'
import { newMachineDestination, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { useRegisterClearSelection } from '@/shared/ui/data-grid/data-grid-clear-selection'
import { DataGridSelectionSlot } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { GalleryChoices } from '@/shared/ui/data-grid/gallery-choices'
import { ConnectDeviceLink, connectDeviceHref } from '@/shared/ui/device-frame/connect-device-link'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { InventorySection } from './inventory-section'
import { useInventoryChoices } from './inventory-text'
import { MachinePlaceholders } from './machine-placeholders'
import { useSelectionActions } from './selection/use-selection-actions'
import type { RefreshResult } from '@/hooks/use-refresh-confirmation'

type Props = {
  /** In the order list view shows their sections. */
  kinds: InventoryKind<InventoryDevice>[]
  /** When the account last opened each machine, by machine id. */
  openedAt: Record<string, number>
  userId: string
  canFilterByOwner: boolean
  /** The kinds of machine the account may add. Undefined until that is known. */
  addable: MachineKindId[] | undefined
  /** The selection over all kinds. */
  selection: InventorySelection
  /** Page actions placed before the one that adds a machine. */
  headerActions: ReactNode
  /** Reads again what the browser holds itself; the list already refreshes the page. */
  onRetry: () => Promise<void>
  refreshResult: RefreshResult
  /** The page reads its machines, for the first time or again. */
  reading: boolean
}

/** The bar of the selected machines, as grids have it. Its X ends the selection. */
const MachineSelectionBar = ({ onClear }: { onClear: () => void }) => {
  useRegisterClearSelection(onClear)
  return <DataGridSelectionSlot />
}

/** The Machines page. It knows no kind of machine: each one brings its machines and how to draw them. */
export function MachineList({
  kinds,
  openedAt,
  userId,
  canFilterByOwner,
  addable: adds,
  selection,
  headerActions,
  onRetry,
  refreshResult,
  reading
}: Props) {
  const t = useTranslations('machines')
  const format = useFormatter()
  const labels = useInventoryChoices()
  const router = useRouter()
  const [retrying, retry] = useTransition()
  const params = useSearchParams()
  const filters = useMemo(() => readFilters(params), [params])
  const gallery = params.get('view') !== 'list'
  const requestedSort = params.get('sort') ?? ''
  const sort = isInventoryChoice('sort', requestedSort) ? requestedSort : defaultSort
  const screenRatios = useDeviceScreenRatios()
  const bulk = useSelectionActions(kinds, selection)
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
  const addable = adds ?? []
  const addHref = newMachineDestination(addable)
  const addKind = addable.length === 1 ? addable[0] : 'any'
  const retryInventory = () =>
    retry(async () => {
      router.refresh()
      await onRetry()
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
  const pending = kinds.some(kind => kind.pending)
  const hasInventory = all.length > 0
  const firstUse = !hasInventory && !unavailable && !pending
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
  const galleryItems = rows.map(device => {
    const kind = kindById[device.kind]
    return {
      key: device.kind + ':' + device.id,
      ratio: kind.ratio(device, screenRatios[device.id]),
      node: (
        <ActionsWait waiting={kind.outdated === true}>
          {kind.tile(device, duplicateNames.has(device.name.toLocaleLowerCase()) ? device.id.slice(-8) : undefined)}
        </ActionsWait>
      )
    }
  })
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
    ...(canFilterByOwner
      ? [{ label: t('filters.owner.label'), param: 'owner', value: filters.owner, choices: labels.owner }]
      : []),
    { label: t('filters.sort.label'), param: 'sort', value: sort, choices: labels.sort },
    { label: t('filters.view.label'), param: 'view', value: gallery ? 'gallery' : 'list', choices: labels.view }
  ]
  const renderPage = (results: ReactNode) => (
    <StandardPage>
      <PageHeader
        page='/machines'
        compact
        subtitle={
          pending ? (
            <div className='flex h-5 items-center'>
              <Skeleton className='h-3 w-16 max-sm:w-4' />
            </div>
          ) : (
            hasInventory && (
              <p role='status'>
                <span className='max-sm:sr-only'>
                  {unavailable ? t('countAvailable', { count: rows.length }) : t('count', { count: rows.length })}
                </span>
                {/* On a phone it stands right after the name of the page, which says what it counts. */}
                <span
                  aria-hidden
                  className='tabular-nums sm:hidden'
                >
                  {format.number(rows.length)}
                </span>
              </p>
            )
          )
        }
        actions={
          <>
            {headerActions}
            {!addHref && adds === undefined ? (
              <Button disabled>
                <IconPlus aria-hidden />
                {t('add.any')}
              </Button>
            ) : null}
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
            (hasInventory || pending ? (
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
  // The way out of a selection stays when a filter hides every machine that could be chosen.
  const selectable = bulk.available || selection.active
  const selectionToggle = selectable && (
    <Button
      variant='secondary'
      size='sm'
      className='px-3'
      aria-label={selection.active ? t('selection.done') : t('selection.selectMachines')}
      aria-pressed={selection.active}
      disabled={bulk.working || kinds.some(kind => kind.outdated)}
      onClick={selection.active ? selection.end : () => selection.start()}
    >
      {selection.active ? <IconCheck aria-hidden /> : <IconListCheck aria-hidden />}
      <span className='max-sm:sr-only'>{selection.active ? t('selection.done') : t('selection.select')}</span>
    </Button>
  )
  return (
    <>
      {hasInventory || pending ? (
        <DataGridWorkspace
          renderPage={renderPage}
          search={{
            value: params.get('q') ?? '',
            items: searchDevices,
            placeholder: t('search.placeholder'),
            label: t('search.label'),
            scope: 'machines',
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
              isRefreshing={retrying || reading}
              refreshResult={refreshResult}
              onRefresh={() => retry(() => router.refresh())}
            />
          }
          selection={{ count: bulk.count, mode: selection.active, actions: selectable && bulk.menu }}
          actions={selectionToggle}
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
                        renderRow={device => (
                          <ActionsWait
                            key={device.id}
                            waiting={kind.outdated === true}
                          >
                            {kind.row(device)}
                          </ActionsWait>
                        )}
                      />
                    )
                  )
                })}
            {!rows.length && pending && (
              <MachinePlaceholders
                gallery={gallery}
                source={filters.source}
              />
            )}
            {!rows.length && !pending && (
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
          {selectable && <MachineSelectionBar onClear={selection.end} />}
        </DataGridWorkspace>
      ) : (
        renderPage(null)
      )}
      {kinds.map(kind => (
        <Fragment key={kind.id}>{kind.dialogs}</Fragment>
      ))}
      {bulk.dialog}
    </>
  )
}
