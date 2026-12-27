'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import {
  IconArrowsSort,
  IconDownload,
  IconFile,
  IconFolder,
  IconFolderOpen,
  IconPencil,
  IconTrash
} from '@tabler/icons-react'
import { functionalUpdate } from '@tanstack/react-table'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { RowActionButton } from '@/components/ui/row-actions'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFormatters } from '@/lib/use-formatters'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DataGrid, type DataGridRowFocus } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { StateView } from '@/shared/ui/state-view'
import { fileEntryDetail, type FileSort, type FileSortDirection } from './file-browser-model'
import type { FileEntry } from './file-source'
import type { RefreshResult } from '@/hooks/use-refresh-confirmation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const sortFields: FileSort[] = ['name', 'size', 'modified']
const sortDirectionArrow = { asc: ' ↑', desc: ' ↓' } satisfies Record<FileSortDirection, string>
const getRowId = (entry: FileEntry) => entry.path
const fileEntrySelector = '[data-file-entry]'

/** The folder's entries and their load state. */
export type FileListing = {
  files: FileEntry[]
  /** Every entry in the folder, before the search narrows `files`. */
  folderEntries?: FileEntry[]
  loading: boolean
  error: Error | null
  /** Words for `error`, where its message is not for the person. */
  failureText?: (error: unknown) => string
  refreshing?: boolean
  refreshResult?: RefreshResult
  onRefresh: () => void
}

/** Search and sort of the listing. */
export type FileListView = {
  searchQuery: string
  sort: FileSort
  sortDirection: FileSortDirection
  onSearchChange: (value: string) => void
  onSort: (sort: FileSort, direction: FileSortDirection) => void
}

/** What a row can do with its entry. Only what is here is offered. */
export type FileEntryActions = {
  onOpen: (entry: FileEntry, trigger?: HTMLButtonElement) => void
  onPrefetch: (path: string) => void | Promise<void>
  onDownload?: (entry: FileEntry) => void
  isDownloading?: (path: string) => boolean
  onRename?: (entry: FileEntry) => void
  onDelete?: (entry: FileEntry) => void
  /** Asks to delete several selected entries at once. */
  onDeleteMany?: (entries: FileEntry[]) => void
  onUpload?: () => void
}

/** The entries picked for a bulk action, by path. */
export type FileListSelection = {
  selectedIds: Set<string>
  onSelectedIdsChange: (selectedIds: Set<string>) => void
  disabled?: boolean
}

export const FileBrowserList = ({
  listing,
  view,
  actions,
  selection,
  focus
}: {
  listing: FileListing
  view: FileListView
  actions: FileEntryActions
  /** Row checkboxes for bulk deletion; shown only where several entries can be deleted at once. */
  selection?: FileListSelection
  /** Returns focus to an entry after a dialog that acted on it closes. */
  focus?: { request?: { path?: string } | null; onRestored?: (found: boolean) => void }
}) => {
  const { files, folderEntries = files, loading, error, failureText, refreshing, refreshResult, onRefresh } = listing
  const { searchQuery, sort, sortDirection, onSearchChange, onSort } = view
  const { onOpen, onPrefetch, onDownload, isDownloading, onRename, onDelete, onDeleteMany, onUpload } = actions
  const bulkSelection = onDeleteMany ? selection : undefined
  const selectedEntries = bulkSelection ? files.filter(entry => bulkSelection.selectedIds.has(entry.path)) : []
  const focusRequest = focus?.request
  const onFocusRestored = focus?.onRestored
  const t = useTranslations('sharedUi.fileBrowser')
  const locale = useLocale()
  const formatters = useFormatters()
  const listRef = useRef<HTMLDivElement>(null)
  const [listWidth, setListWidth] = useState(0)
  const compact = listWidth > 0 && listWidth < 560
  // Leaves room for the other columns plus the grid panel's padding and border (about 10px), so the table never scrolls sideways.
  const otherColumnsWidth = (compact ? 120 : 416) + (bulkSelection ? 32 : 0)
  const nameWidth = Math.min(720, Math.max(160, listWidth - otherColumnsWidth))
  const [keyboardFocusPath, setKeyboardFocusPath] = useState<string>()
  useEffect(() => {
    const list = listRef.current
    if (!list || typeof ResizeObserver === 'undefined') return
    const measure = () => setListWidth(list.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    measure()
    return () => observer.disconnect()
  }, [])

  const focusRow = useMemo<DataGridRowFocus | undefined>(() => {
    if (keyboardFocusPath) {
      return {
        id: keyboardFocusPath,
        selector: fileEntrySelector,
        onComplete: () => setKeyboardFocusPath(undefined)
      }
    }
    if (!focusRequest) return
    return { id: focusRequest.path ?? '', selector: fileEntrySelector, onComplete: onFocusRestored }
  }, [focusRequest, keyboardFocusPath, onFocusRestored])

  const columns = useMemo<DataGridColumnDef<FileEntry>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: t('columns.name'),
        size: nameWidth,
        sortDescFirst: false,
        enableHiding: false,
        enableSorting: !compact,
        meta: { skeleton: { kind: compact ? 'stacked' : 'text' } },
        cell: ({ row: { original: entry, index } }) => {
          const isDirectory = entry.type === 'directory'
          const Icon = isDirectory ? IconFolder : IconFile
          return (
            <Button
              type='button'
              variant='bare'
              className='h-auto min-h-8 w-full min-w-0 justify-start px-0 text-left'
              aria-label={entry.name}
              data-file-entry={entry.path}
              onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                if (!['ArrowDown', 'ArrowUp', 'End', 'Home'].includes(event.key)) return
                event.preventDefault()
                let nextIndex = event.key === 'Home' ? 0 : files.length - 1
                if (event.key === 'ArrowDown') nextIndex = Math.min(index + 1, files.length - 1)
                if (event.key === 'ArrowUp') nextIndex = Math.max(index - 1, 0)
                setKeyboardFocusPath(files[nextIndex]?.path)
              }}
              onMouseEnter={() => {
                if (isDirectory) void onPrefetch(entry.path)
              }}
              onClick={event => onOpen(entry, event.currentTarget)}
            >
              <Icon className={isDirectory ? 'size-4 text-primary' : 'size-4 text-foreground-muted'} />
              <span className='grid min-w-0'>
                <span className='truncate'>{entry.name}</span>
                {isDownloading?.(entry.path) ? (
                  <span className='text-xs font-normal text-foreground-muted'>{t('preparingDownload')}</span>
                ) : null}
                {compact ? (
                  <span className='truncate text-xs font-normal text-foreground-muted'>
                    {fileEntryDetail(t, entry, locale)}
                    {entry.modifiedAt ? ` · ${formatters.dateTime(entry.modifiedAt)}` : ''}
                  </span>
                ) : null}
              </span>
            </Button>
          )
        }
      },
      {
        id: 'size',
        accessorKey: 'sizeBytes',
        header: t('columns.size'),
        size: 100,
        meta: { kind: 'bytes' },
        cell: ({ row: { original: entry } }) =>
          entry.type === 'directory' && entry.itemCount === null ? (
            <DataGridEmpty />
          ) : (
            <span className='text-foreground-muted'>{fileEntryDetail(t, entry, locale)}</span>
          )
      },
      {
        id: 'modified',
        accessorKey: 'modifiedAt',
        header: t('columns.modified'),
        size: 192,
        cell: ({ row }) => (
          <span className='whitespace-nowrap text-foreground-muted'>
            {formatters.dateTime(row.original.modifiedAt)}
          </span>
        )
      }
    ],
    [compact, files, formatters, isDownloading, locale, nameWidth, onOpen, onPrefetch, t]
  )
  const sorting = [{ id: sort, desc: sortDirection === 'desc' }]

  return (
    <div
      ref={listRef}
      data-file-list=''
      className='min-w-0'
    >
      <DataGridWorkspace
        search={{
          value: searchQuery,
          locallyByDefault: true,
          scope: 'folder',
          placeholder: t('searchPlaceholder'),
          items: () =>
            folderEntries.map(entry => ({
              key: entry.path,
              title: entry.name,
              detail: entry.type === 'directory' ? t('folder') : t('inspector.file'),
              open: () => onOpen(entry)
            })),
          onChange: onSearchChange,
          onSubmit: onSearchChange
        }}
        disabled={loading}
        selection={
          bulkSelection && onDeleteMany
            ? {
                count: selectedEntries.length,
                actions: (
                  <Button
                    type='button'
                    variant='danger-ghost'
                    disabled={bulkSelection.disabled}
                    onClick={() => onDeleteMany(selectedEntries)}
                  >
                    <IconTrash className='size-4' />
                    {t('deleteSelected')}
                  </Button>
                )
              }
            : undefined
        }
        actions={
          <>
            {compact ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    aria-label={t('sortLabel', { field: t(`columns.${sort}`), direction: sortDirection })}
                  >
                    <IconArrowsSort className='size-4' />
                    {t('sort')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  {sortFields.map(field => (
                    <DropdownMenuItem
                      key={field}
                      onClick={() => onSort(field, field === sort && sortDirection === 'asc' ? 'desc' : 'asc')}
                    >
                      {t(`columns.${field}`)}
                      {field === sort ? sortDirectionArrow[sortDirection] : ''}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <PlatformPageRefreshButton
              showLabel
              variant='ghost'
              disabled={loading}
              isRefreshing={refreshing}
              pendingLabel={t('refreshing')}
              refreshResult={refreshResult}
              onRefresh={onRefresh}
            />
          </>
        }
      >
        <DataGrid
          columns={compact ? columns.slice(0, 1) : columns}
          data={files}
          virtualized={{ label: t('entriesLabel'), resetKey: searchQuery }}
          focusRow={focusRow}
          getRowId={getRowId}
          loading={loading}
          selection={bulkSelection}
          sorting={sorting}
          onSortingChange={updater => {
            const [next] = functionalUpdate(updater, sorting)
            if (next?.id === 'name' || next?.id === 'size' || next?.id === 'modified') {
              onSort(next.id, next.desc ? 'desc' : 'asc')
            }
          }}
          rowContextMenu={({ original: entry }) => (
            <>
              {entry.type === 'file' && onDownload ? (
                <ContextMenuItem
                  disabled={isDownloading?.(entry.path)}
                  onSelect={() => onDownload(entry)}
                >
                  <IconDownload className='size-4' />
                  {isDownloading?.(entry.path) ? t('preparingDownload') : t('download')}
                </ContextMenuItem>
              ) : null}
              {entry.type === 'directory' ? (
                <ContextMenuItem onSelect={() => onOpen(entry)}>
                  <IconFolderOpen className='size-4' /> {t('openFolder')}
                </ContextMenuItem>
              ) : null}
              {onRename ? (
                <ContextMenuItem onSelect={() => onRename(entry)}>
                  <IconPencil className='size-4' /> {t('rename.submit')}
                </ContextMenuItem>
              ) : null}
              {onDeleteMany && bulkSelection?.selectedIds.has(entry.path) && selectedEntries.length > 1 ? (
                <ContextMenuItem
                  variant='danger'
                  disabled={bulkSelection.disabled}
                  onSelect={() => onDeleteMany(selectedEntries)}
                >
                  <IconTrash className='size-4' /> {t('deleteSelectedCount', { count: selectedEntries.length })}
                </ContextMenuItem>
              ) : null}
              {onDelete ? (
                <ContextMenuItem
                  variant='danger'
                  onSelect={() => onDelete(entry)}
                >
                  <IconTrash className='size-4' /> {t('deleteAction')}
                </ContextMenuItem>
              ) : null}
            </>
          )}
          rowQuickAction={({ original: entry }) => {
            if (entry.type !== 'file') {
              return (
                <RowActionButton
                  label={t('openNamed', { name: entry.name })}
                  onClick={() => onOpen(entry)}
                >
                  <IconFolderOpen
                    aria-hidden
                    className='size-4'
                  />
                </RowActionButton>
              )
            }
            if (!onDownload) return null
            const label = t('downloadNamed', { name: entry.name })
            return (
              <Tooltip>
                <TooltipTrigger asChild>
                  <MutationButton
                    type='button'
                    variant='ghost'
                    size='icon-sm'
                    aria-label={label}
                    pending={isDownloading?.(entry.path)}
                    pendingLabel={<span className='sr-only'>{t('preparingDownload')}</span>}
                    onClick={() => onDownload(entry)}
                  >
                    <IconDownload
                      aria-hidden
                      className='size-4'
                    />
                  </MutationButton>
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
              </Tooltip>
            )
          }}
          emptyState={
            error ? (
              <StateView
                scope='grid'
                kind='error'
                title={t('loadFailed')}
                description={failureText?.(error) ?? error.message}
                actions={[{ label: t('tryAgain'), onClick: onRefresh }]}
              />
            ) : (
              <DataGridEmptyState
                artwork='files'
                title={t('empty.title')}
                description={onUpload ? t('empty.description') : undefined}
                actions={onUpload ? [{ label: t('uploadFiles'), onClick: onUpload }] : undefined}
              />
            )
          }
        />
      </DataGridWorkspace>
    </div>
  )
}
