'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { fileFolderKey, filterAndSortFiles, type FileSort, type FileSortDirection } from './file-browser-model'
import type { FileEntry, FileFolder, FileSource } from './file-source'

/** The open folder of a source and what can be done with its entries. Give the component a `key` of the source. */
export const useFileBrowser = (source: FileSource) => {
  const t = useTranslations('sharedUi.fileBrowser.toasts')
  const locale = useLocale()
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [currentPath, setCurrentPath] = useState(source.start)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedFile, setSelectedFile] = useState<FileEntry | null>(null)
  const [sort, setSort] = useState<FileSort>('name')
  const [sortDirection, setSortDirection] = useState<FileSortDirection>('asc')
  const inFlightDownloads = useRef(new Map<string, string>())
  const [pendingDownloads, setPendingDownloads] = useState(() => new Map<string, string>())

  const filesQuery = useQuery<FileFolder, Error>({
    queryKey: fileFolderKey(source, currentPath),
    queryFn: ({ signal }) => source.list(currentPath, signal),
    gcTime: 5 * 60 * 1000,
    staleTime: 10_000,
    retry: 1
  })
  const folder = filesQuery.data
  // The answer for one folder names the topmost one for all of them, also while the next folder loads.
  const [root, setRoot] = useState(folder?.root)
  useValueChange([folder], () => {
    if (folder?.root) setRoot(folder.root)
  })

  const files = useMemo(
    () =>
      filterAndSortFiles({
        files: folder?.entries ?? [],
        query: searchQuery,
        sort,
        direction: sortDirection,
        locale,
        hiddenLast: source.hiddenLast
      }),
    [folder, searchQuery, sort, sortDirection, locale, source.hiddenLast]
  )
  // Only listed entries stay selected, so a search never hides an entry that a bulk action would still delete.
  const selectionRows = useMemo(() => files.map(entry => ({ id: entry.path })), [files])
  const {
    selectedIds: selectedPaths,
    setSelectedIds: setSelectedPaths,
    deselect,
    clearSelection
  } = useRowSelection(selectionRows)

  const navigateTo = useCallback(
    (path: string) => {
      setCurrentPath(path)
      setSearchQuery('')
      setSelectedFile(null)
      clearSelection()
    },
    [clearSelection]
  )

  const prefetchPath = useCallback(
    (path: string) =>
      queryClient.prefetchQuery({
        queryKey: fileFolderKey(source, path),
        queryFn: ({ signal }) => source.list(path, signal),
        staleTime: 10_000
      }),
    [source, queryClient]
  )

  const updateParentCache = useCallback(
    (path: string, update: (entries: FileEntry[]) => FileEntry[]) => {
      queryClient.setQueryData<FileFolder>(fileFolderKey(source, path), current => ({
        ...current,
        entries: update(current?.entries ?? [])
      }))
    },
    [source, queryClient]
  )
  const readAllAgain = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: source.queryKey }),
    [source, queryClient]
  )

  const createDirectory = useCallback(
    async (name: string) => {
      if (!source.createFolder) return false
      try {
        const created = await source.createFolder(currentPath, name)
        updateParentCache(currentPath, current => [...current, created])
        toast({
          title: t('created'),
          description: t('createdDescription', { name: created.name, path: currentPath }),
          variant: 'success'
        })
        return true
      } catch (error) {
        failureText.toast(t('createFailed'), error)
        return false
      }
    },
    [failureText, source, currentPath, t, updateParentCache]
  )

  const renameFile = useCallback(
    async (entry: FileEntry, name: string) => {
      if (!source.rename) return null
      try {
        const renamed = await source.rename(entry, name)
        updateParentCache(currentPath, current =>
          current.map(candidate => (candidate.path === entry.path ? renamed : candidate))
        )
        setSelectedFile(current => (current?.path === entry.path ? renamed : current))
        if (entry.type === 'directory') readAllAgain()
        toast({ title: t('renamed'), description: t('renamedDescription', { from: entry.name, to: renamed.name }) })
        return renamed
      } catch (error) {
        failureText.toast(t('renameFailed'), error)
        return null
      }
    },
    [failureText, source, currentPath, readAllAgain, t, updateParentCache]
  )

  const deleteFile = useCallback(
    async (entry: FileEntry) => {
      if (!source.remove) return false
      try {
        await source.remove(entry)
        updateParentCache(currentPath, current => current.filter(candidate => candidate.path !== entry.path))
        setSelectedFile(current => (current?.path === entry.path ? null : current))
        if (entry.type === 'directory') readAllAgain()
        toast({
          title: t('deleted', { count: 1 }),
          description: t('deletedDescription', { name: entry.name }),
          variant: 'success'
        })
        return true
      } catch (error) {
        failureText.toast(t('deleteFailed'), error)
        return false
      }
    },
    [failureText, source, currentPath, readAllAgain, t, updateParentCache]
  )

  /** Deletes the entries, reports one summary and keeps the entries that failed selected. */
  const deleteFiles = useCallback(
    async (entries: readonly FileEntry[]) => {
      const { removeMany } = source
      if (!removeMany) return new Set<string>()
      const { succeededIds } = await runBulkAction(
        failureText,
        entries.map(entry => ({ id: entry.path })),
        items => removeMany(items.map(item => item.id)),
        {
          successTitle: t('deleted', { count: entries.length }),
          failureTitle: t('bulkDeleteFailed')
        }
      )
      updateParentCache(currentPath, current => current.filter(candidate => !succeededIds.has(candidate.path)))
      setSelectedFile(current => (current && succeededIds.has(current.path) ? null : current))
      deselect(succeededIds)
      readAllAgain()
      return succeededIds
    },
    [failureText, source, currentPath, deselect, readAllAgain, t, updateParentCache]
  )

  const downloadFile = useCallback(
    async (entry: FileEntry) => {
      if (entry.type !== 'file' || !source.download) return
      const key = entry.path
      const inFlight = inFlightDownloads.current
      if (inFlight.has(key)) return
      inFlight.set(key, entry.name)
      setPendingDownloads(new Map(inFlight))
      try {
        await source.download(entry)
      } catch (error) {
        failureText.toast(t('downloadFailed'), error)
      } finally {
        inFlight.delete(key)
        setPendingDownloads(new Map(inFlight))
      }
    },
    [failureText, source, t]
  )
  const isDownloading = useCallback((path: string) => pendingDownloads.has(path), [pendingDownloads])

  return {
    createDirectory,
    currentPath,
    deleteFile,
    deleteFiles,
    downloadFile,
    error: filesQuery.error,
    files,
    folderEntries: folder?.entries ?? [],
    hasLoadedFiles: folder !== undefined,
    isDownloading,
    downloadingNames: [...pendingDownloads.values()],
    isRefreshing: filesQuery.isFetching && folder !== undefined,
    isTruncated: folder?.truncated ?? false,
    navigateTo,
    prefetchPath,
    refresh: filesQuery.refetch,
    refreshResult: { version: filesQuery.dataUpdatedAt, succeeded: !filesQuery.error },
    renameFile,
    roots: root ? [root] : source.roots,
    searchQuery,
    selectedFile,
    selectedPaths,
    setSearchQuery,
    setSelectedFile,
    setSelectedPaths,
    setSort,
    setSortDirection,
    sort,
    sortDirection
  }
}
