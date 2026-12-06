'use client'

import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FormField } from '@/components/ui/form-field'
import { Sheet } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { SearchField } from '@/shared/ui/search-field'
import {
  SearchGridContext,
  useWorkspaceSearchScope,
  type LocalSearchItem
} from '@/shared/ui/workspace-search/search-context'
import { DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilterSheetContent, DataGridFilterTrigger } from './data-grid-filter-controls'
import { DataGridFilterSummary } from './data-grid-filter-summary'
import { DataGridSelectionBar, DataGridSelectionContext } from './data-grid-selection-bar'
import { DataGridToolbar } from './data-grid-toolbar'
import { DataGridColumnToolbarContext } from './data-grid-toolbar-context'
import styles from '@/shared/ui/page/page-toolbar.module.css'

export type DataGridFilterEntry = {
  id: string
  label: string
  value: string
  onRemove: () => void
}

export type DataGridPageLayout = (toolbar: ReactNode, content: ReactNode) => ReactNode

type DataGridWorkspaceProps = {
  renderPage?: DataGridPageLayout
  search: string
  appliedSearch?: string
  searchPlaceholder: string
  searchLabel?: string
  searchScopeLabel?: string
  searchLocallyByDefault?: boolean
  searchItems?: (query: string) => LocalSearchItem[]
  searchRemoteItems?: (query: string, signal: AbortSignal) => Promise<LocalSearchItem[]>
  onSearchChange: (value: string) => void
  onSearch: (value: string) => void | Promise<void>
  filters?: ReactNode
  filterButton?: { label: string; showLabelOnMobile?: boolean }
  filterTitle?: string
  filterDescription?: string
  activeFilters?: DataGridFilterEntry[]
  onResetFilters?: () => void
  selectedCount?: number
  selectionMode?: boolean
  stickyMobileSelection?: boolean
  bulkActions?: ReactNode
  searchActions?: ReactNode
  actions?: ReactNode
  refresh?: ReactNode
  notice?: ReactNode
  disabled?: boolean
  updating?: boolean
  toolbarLayout?: 'spread' | 'compact'
  columnsInToolbar?: boolean
  children: ReactNode
  className?: string
}

const reservePageToolbarSpace = (toolbar: HTMLDivElement | null) => {
  if (!toolbar || toolbar.closest('header')) return
  const page = toolbar.closest<HTMLElement>(`.${styles.page}`)
  if (!page) return

  const searchSlot = page.querySelector<HTMLElement>(`header .${styles.breadcrumbRow} [data-workspace-search-slot]`)
  const measure = () => {
    page.style.setProperty('--page-toolbar-width', `${toolbar.getBoundingClientRect().width}px`)
    const width = searchSlot?.getBoundingClientRect().width ?? 0
    page.style.setProperty('--page-search-space', width ? `calc(${width}px + 0.5rem)` : '0px')
  }
  measure()
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
  observer?.observe(toolbar, { box: 'border-box' })
  if (searchSlot) observer?.observe(searchSlot, { box: 'border-box' })
  return () => {
    observer?.disconnect()
    page.style.removeProperty('--page-toolbar-width')
    page.style.removeProperty('--page-search-space')
  }
}

export const DataGridWorkspace = ({
  renderPage,
  search,
  appliedSearch = search,
  searchPlaceholder,
  searchLabel,
  searchScopeLabel,
  searchLocallyByDefault,
  searchItems,
  searchRemoteItems,
  onSearchChange,
  onSearch,
  filters,
  filterButton,
  filterTitle = 'Filters',
  filterDescription,
  activeFilters = [],
  onResetFilters,
  selectedCount = 0,
  selectionMode = false,
  stickyMobileSelection = false,
  bulkActions,
  searchActions,
  actions,
  refresh,
  notice,
  disabled = false,
  updating,
  toolbarLayout = 'spread',
  columnsInToolbar = false,
  children,
  className
}: DataGridWorkspaceProps) => {
  const filterTriggerRef = useRef<HTMLButtonElement>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [columnToolbarTarget, setColumnToolbarTarget] = useState<HTMLDivElement | null>(null)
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
    ? [{ id: 'grid-text', label: 'Contains text', value: appliedSearch, onRemove: clearText }, ...activeFilters]
    : activeFilters
  const filterCount = activeFilters.length + Number(Boolean(appliedSearch.trim()))
  const hasSelection = selectionMode || selectedCount > 0
  const compact = toolbarLayout === 'compact'
  const scopeName = searchPlaceholder.replace(/^Search\s+/i, '')
  const { anchorRef, filterHost } = useWorkspaceSearchScope({
    localByDefault: searchLocallyByDefault,
    label: searchScopeLabel ?? scopeName.charAt(0).toUpperCase() + scopeName.slice(1),
    value: appliedSearch,
    disabled,
    apply: applyText,
    items: searchItems,
    loadItems: searchRemoteItems
  })
  const filterTrigger = (
    <DataGridFilterTrigger
      label={filterButton?.label}
      filterCount={filterCount}
      compact={false}
      disabled={disabled}
      triggerRef={filterTriggerRef}
    />
  )
  const toolbar = (
    <div
      ref={reservePageToolbarSpace}
      data-slot='data-grid-toolbar'
      className={cn(
        'grid min-w-0 items-center [&_button]:transition-none',
        styles.toolbar,
        compact && 'sm:w-fit sm:max-w-full'
      )}
    >
      <div
        ref={anchorRef}
        className='col-start-1 row-start-1 min-w-0'
      >
        <DataGridToolbar
          filterControl={filterHost ? createPortal(filterTrigger, filterHost) : filterTrigger}
          searchActions={
            <>
              {searchActions}
              {columnsInToolbar ? (
                <div
                  ref={setColumnToolbarTarget}
                  data-slot='data-grid-column-controls'
                  className='shrink-0'
                />
              ) : null}
            </>
          }
          actions={actions}
          refresh={refresh}
          disabled={disabled}
          layout={toolbarLayout}
        />
      </div>
    </div>
  )
  const content = (
    <div
      data-search-workspace=''
      className={cn('grid min-w-0 gap-3', className)}
    >
      {notice}
      <div className={cn('grid min-w-0 gap-1', styles.toolbarArea, renderPage && 'empty:hidden')}>
        {!renderPage && toolbar}
        {filterCount > 0 ? (
          <DataGridFilterSummary
            filters={shownFilters}
            disabled={disabled}
            onReset={resetFilters}
            onBeforeRemove={() => filterTriggerRef.current?.focus()}
          />
        ) : null}
      </div>
      <DataGridEmptyContext.Provider
        value={{
          hasSearch: Boolean(appliedSearch.trim()),
          hasFilters: activeFilters.length > 0,
          disabled,
          clearSearch: clearText,
          clearFilters: onResetFilters
        }}
      >
        <DataGridColumnToolbarContext.Provider value={columnsInToolbar ? columnToolbarTarget : undefined}>
          <DataGridSelectionContext.Provider
            value={
              bulkActions || hasSelection ? (
                <DataGridSelectionBar
                  active={hasSelection}
                  count={selectedCount}
                  sticky={stickyMobileSelection}
                >
                  {bulkActions}
                </DataGridSelectionBar>
              ) : null
            }
          >
            <SearchGridContext.Provider value={anchorRef}>
              <div className='relative grid min-w-0 gap-3'>
                {updating && !disabled ? (
                  <div
                    role='status'
                    className='pointer-events-none absolute inset-x-0 bottom-full mb-1 h-0.5 rounded-full bg-primary/60 motion-safe:animate-pulse'
                  >
                    <span className='sr-only'>Updating results…</span>
                  </div>
                ) : null}
                {children}
              </div>
            </SearchGridContext.Provider>
          </DataGridSelectionContext.Provider>
        </DataGridColumnToolbarContext.Provider>
      </DataGridEmptyContext.Provider>
    </div>
  )
  return (
    <Sheet
      open={filtersOpen}
      onOpenChange={changeSheet}
    >
      {renderPage ? renderPage(toolbar, content) : content}
      <DataGridFilterSheetContent
        title={filterTitle}
        description={filterDescription}
        disabled={disabled}
        hasActiveFilters={filterCount > 0 || Boolean(search)}
        onResetFilters={resetFilters}
        onClose={() => changeSheet(false)}
      >
        <FormField
          label='Contains text'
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
