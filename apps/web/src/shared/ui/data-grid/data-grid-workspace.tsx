'use client'

import { useContext, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ControlGroup, ControlGroupDivider } from '@/components/ui/control-group'
import { FormField } from '@/components/ui/form-field'
import { Sheet } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { ListPageContext } from '@/shared/ui/page/list-page-context'
import { SearchField } from '@/shared/ui/search-field'
import { WorkspaceSearchTrigger } from '@/shared/ui/workspace-search/header-slot'
import {
  SearchGridContext,
  useWorkspaceSearchScope,
  type LocalSearchItem,
  type SearchCategory
} from '@/shared/ui/workspace-search/search-context'
import {
  DataGridBulkActionsContext,
  DataGridBulkButtons,
  noBulkActions,
  type DataGridBulkAction
} from './data-grid-bulk-actions'
import { DataGridClearSelectionContext, useClearSelectionHandle } from './data-grid-clear-selection'
import { DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilterSheetContent, DataGridFilterTrigger } from './data-grid-filter-controls'
import { DataGridFilterSummary } from './data-grid-filter-summary'
import { DataGridSelectionBar, DataGridSelectionContext } from './data-grid-selection-bar'
import { DataGridToolbar } from './data-grid-toolbar'
import { DataGridViewOptionsButton } from './data-grid-view-options'
import { DataGridViewSwitch } from './data-grid-view-switch'
import { DataGridViewContext, DataGridViewOptionsHost, useGridView } from './use-grid-view'
import type { CardList } from '@/shared/model/settings/grid-view-preference'
import styles from '@/shared/ui/page/page-toolbar.module.css'

export type DataGridFilterEntry = {
  id: string
  label: string
  value: string
  onRemove: () => void
}

export type DataGridPageLayout = (content: ReactNode) => ReactNode

/** What a grid lists, as the workspace search names it, and the search category it belongs to, if any. */
const searchScopes = {
  activeRuns: undefined,
  aiProviders: undefined,
  apkLibrary: 'apkLibrary',
  apkReview: undefined,
  assignedGroups: undefined,
  auditLog: undefined,
  containers: 'containers',
  deviceActivity: undefined,
  deviceRunHistory: undefined,
  folder: undefined,
  gateways: undefined,
  groups: 'groups',
  hosts: undefined,
  images: 'images',
  machines: 'devices',
  models: undefined,
  networks: 'networks',
  permissions: undefined,
  policies: undefined,
  previewResources: undefined,
  processes: undefined,
  relatedContainers: undefined,
  rememberedDevices: undefined,
  resources: undefined,
  runHistory: 'runHistory',
  scheduledTasks: undefined,
  schedules: 'schedules',
  services: undefined,
  sessions: undefined,
  users: 'users',
  volumes: 'volumes',
  webhooks: undefined,
  workflows: 'workflows',
  zones: undefined
} as const satisfies Record<string, SearchCategory | undefined>
type DataGridSearchScope = keyof typeof searchScopes

/** The grid's text search: the draft in the field, the applied query, and how the workspace search finds rows. */
type DataGridWorkspaceSearch = {
  value: string
  applied?: string
  placeholder: string
  label?: string
  /** What the grid lists, named by the workspace search as "In {scope}" (sharedUi.dataGrid.scopes). */
  scope: DataGridSearchScope
  locallyByDefault?: boolean
  items?: (query: string) => LocalSearchItem[]
  remoteItems?: (query: string, signal: AbortSignal) => Promise<LocalSearchItem[]>
  onChange: (value: string) => void
  onSubmit: (value: string) => void | Promise<void>
}

/** The filter sheet and the summary of applied filters. */
export type DataGridWorkspaceFilter = {
  content?: ReactNode
  button?: { label: string; showLabelOnMobile?: boolean }
  title?: string
  description?: string
  active?: DataGridFilterEntry[]
  onReset?: () => void
}

/** The selection bar and the bulk actions it shows while rows are selected. */
type DataGridWorkspaceSelection = {
  count?: number
  mode?: boolean
  stickyMobile?: boolean
  /** The actions on the selected rows. The menus of these rows offer them too. */
  bulkActions?: readonly DataGridBulkAction[]
  /** Controls that are no plain actions, instead of `bulkActions`. The menus of the rows do not show them. */
  actions?: ReactNode
}

type DataGridWorkspaceProps = (
  { sectionTitle: string; renderPage?: never } | { sectionTitle?: never; renderPage?: DataGridPageLayout }
) & {
  search: DataGridWorkspaceSearch
  filter?: DataGridWorkspaceFilter
  selection?: DataGridWorkspaceSelection
  /** What the list covers, such as every resource or only Rebroid's. It stands in front of the filters. */
  scope?: ReactNode
  /** What can be done with the list as a whole. What adds to it stands beside the title of the page. */
  actions?: ReactNode
  refresh?: ReactNode
  notice?: ReactNode
  disabled?: boolean
  updating?: boolean
  /** Lets the person show the grid as cards, and remembers the choice under this name. */
  cards?: CardList
  children: ReactNode
  className?: string
}

export const DataGridWorkspace = ({
  sectionTitle,
  renderPage,
  search: searchControl,
  filter = {},
  selection = {},
  scope,
  actions,
  refresh,
  notice,
  disabled = false,
  updating,
  cards,
  children,
  className
}: DataGridWorkspaceProps) => {
  const t = useTranslations('sharedUi.dataGrid')
  const {
    value: search,
    applied: appliedSearch = search,
    placeholder: searchPlaceholder,
    label: searchLabel,
    scope: searchScope,
    locallyByDefault: searchLocallyByDefault,
    items: searchItems,
    remoteItems: searchRemoteItems,
    onChange: onSearchChange,
    onSubmit: onSearch
  } = searchControl
  const {
    content: filters,
    button: filterButton,
    title: filterTitle = t('filters'),
    description: filterDescription,
    active: activeFilters = [],
    onReset: onResetFilters
  } = filter
  const {
    count: selectedCount = 0,
    mode: selectionMode = false,
    stickyMobile: stickyMobileSelection = false,
    bulkActions,
    actions: selectionControls
  } = selection
  const bodyRef = useRef<HTMLDivElement>(null)
  const { view, selectable: viewSelectable, choose: chooseView } = useGridView(cards, bodyRef)
  const [viewOptionsHost, setViewOptionsHost] = useState<HTMLElement | null>(null)
  const barContent = bulkActions?.length ? <DataGridBulkButtons actions={bulkActions} /> : selectionControls
  const filterTriggerRef = useRef<HTMLButtonElement>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const pendingText = useRef(false)
  const applyText = (value: string) => {
    pendingText.current = false
    onSearchChange(value)
    if (onSearch !== onSearchChange) void onSearch(value)
  }
  const submitPendingText = (value: string) => {
    if (!pendingText.current || disabled) return
    pendingText.current = false
    return onSearch(value)
  }
  const changeSheet = (open: boolean) => {
    if (!open) void submitPendingText(search)
    setFiltersOpen(open)
  }
  const clearText = () => applyText('')
  const resetFilters = () => {
    if (search || appliedSearch) clearText()
    onResetFilters?.()
  }
  const shownFilters = appliedSearch.trim()
    ? [{ id: 'grid-text', label: t('containsText'), value: appliedSearch, onRemove: clearText }, ...activeFilters]
    : activeFilters
  const filterCount = activeFilters.length + Number(Boolean(appliedSearch.trim()))
  const hasSelection = selectionMode || selectedCount > 0
  const clearSelection = useClearSelectionHandle()
  const { anchorRef, openSearch } = useWorkspaceSearchScope({
    localByDefault: searchLocallyByDefault,
    label: t(`scopes.${searchScope}`),
    category: searchScopes[searchScope],
    value: appliedSearch,
    disabled,
    apply: applyText,
    items: searchItems,
    loadItems: searchRemoteItems
  })
  const listPage = useContext(ListPageContext)
  const isPageList = !sectionTitle && (renderPage !== undefined || listPage !== null)
  // The search of a page about a list stands with the filters of that list, instead of in the header.
  const searchHere = isPageList && openSearch !== undefined
  const filterTrigger = (
    <DataGridFilterTrigger
      label={filterButton?.label}
      filterCount={filterCount}
      grouped={searchHere}
      disabled={disabled}
      triggerRef={filterTriggerRef}
    />
  )
  const filterSummary = filterCount > 0 && (
    <DataGridFilterSummary
      wrap={Boolean(sectionTitle)}
      filters={shownFilters}
      disabled={disabled}
      onReset={resetFilters}
      onBeforeRemove={() => filterTriggerRef.current?.focus()}
    />
  )
  const viewControls = viewSelectable ? (
    <ControlGroup className='max-md:hidden'>
      {/* In front of the switch, which stays where it is as the options come and go. */}
      {view === 'cards' ? (
        <>
          <span
            ref={setViewOptionsHost}
            className='peer inline-flex empty:hidden'
          >
            {viewOptionsHost ? null : <DataGridViewOptionsButton />}
          </span>
          <ControlGroupDivider className='peer-empty:hidden' />
        </>
      ) : null}
      <DataGridViewSwitch
        value={view}
        onChange={chooseView}
      />
    </ControlGroup>
  ) : null
  const toolbar = (
    <DataGridToolbar
      ref={anchorRef}
      scope={scope}
      filter={
        searchHere ? (
          <ControlGroup>
            {filterTrigger}
            <WorkspaceSearchTrigger onOpen={openSearch} />
          </ControlGroup>
        ) : (
          filterTrigger
        )
      }
      actions={actions}
      refresh={refresh ?? listPage?.refresh}
      view={viewControls}
      disabled={disabled}
    />
  )
  const Container = sectionTitle ? 'section' : 'div'
  const content = (
    <Container
      aria-label={sectionTitle}
      data-search-workspace=''
      className={cn('grid min-w-0 gap-3', sectionTitle && '@container/grid-section', className)}
    >
      {notice}
      {sectionTitle ? (
        <div
          ref={anchorRef}
          className={styles.gridSectionHeader}
        >
          <h2 className='px-1 text-sm font-medium touch:text-base'>{sectionTitle}</h2>
          <div className={styles.gridSectionFilters}>
            {filterTrigger}
            {filterSummary}
          </div>
          <div className={styles.gridSectionActions}>
            {hasSelection && barContent ? barContent : actions}
            {refresh}
          </div>
        </div>
      ) : (
        <div className='grid min-w-0 gap-2'>
          {toolbar}
          {filterSummary}
        </div>
      )}
      <DataGridEmptyContext.Provider
        value={{
          hasSearch: Boolean(appliedSearch.trim()),
          hasFilters: activeFilters.length > 0,
          disabled,
          clearSearch: clearText,
          clearFilters: onResetFilters
        }}
      >
        <DataGridSelectionContext.Provider
          value={
            !sectionTitle && (barContent || hasSelection) ? (
              <DataGridSelectionBar
                active={hasSelection}
                count={selectedCount}
                sticky={stickyMobileSelection}
                floating
                onClear={clearSelection.clear}
              >
                {barContent}
              </DataGridSelectionBar>
            ) : null
          }
        >
          <DataGridClearSelectionContext.Provider value={clearSelection}>
            <SearchGridContext.Provider value={anchorRef}>
              <div
                ref={bodyRef}
                data-slot='data-grid-body'
                className='relative grid min-w-0 gap-3'
              >
                {updating && !disabled ? (
                  <div
                    role='status'
                    className='pointer-events-none absolute inset-x-0 bottom-full mb-1 h-0.5 rounded-full bg-primary/60 motion-safe:animate-pulse'
                  >
                    <span className='sr-only'>{t('updating')}</span>
                  </div>
                ) : null}
                <DataGridViewContext value={view}>
                  <DataGridViewOptionsHost value={viewOptionsHost}>
                    <DataGridBulkActionsContext value={bulkActions ?? noBulkActions}>
                      <ListPageContext value={null}>{children}</ListPageContext>
                    </DataGridBulkActionsContext>
                  </DataGridViewOptionsHost>
                </DataGridViewContext>
              </div>
            </SearchGridContext.Provider>
          </DataGridClearSelectionContext.Provider>
        </DataGridSelectionContext.Provider>
      </DataGridEmptyContext.Provider>
    </Container>
  )
  return (
    <Sheet
      open={filtersOpen}
      onOpenChange={changeSheet}
    >
      {renderPage ? renderPage(content) : content}
      <DataGridFilterSheetContent
        title={filterTitle}
        description={filterDescription}
        disabled={disabled}
        hasActiveFilters={filterCount > 0 || Boolean(search)}
        onResetFilters={resetFilters}
        onClose={() => changeSheet(false)}
      >
        <FormField
          label={t('containsText')}
          layout='vertical'
        >
          <SearchField
            value={search}
            placeholder={searchPlaceholder}
            ariaLabel={searchLabel ?? searchPlaceholder}
            disabled={disabled}
            onValueChange={value => {
              pendingText.current = true
              onSearchChange(value)
            }}
            onSearch={submitPendingText}
          />
        </FormField>
        {filters}
      </DataGridFilterSheetContent>
    </Sheet>
  )
}
