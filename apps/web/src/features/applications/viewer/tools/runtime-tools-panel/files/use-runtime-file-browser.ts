'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  createApplicationRuntimeDirectoryAction,
  deleteApplicationRuntimeFileAction,
  renameApplicationRuntimeFileAction
} from '@/server/orchestrator/applications/actions/runtime/file-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { downloadDataUrl } from '../runtime-tools-panel.utils'
import {
  filterAndSortRuntimeFiles,
  runtimeDownloadsPath,
  type RuntimeFileSort,
  type RuntimeFileSortDirection
} from './downloads-tools-section-model'
import type { ApplicationRuntimeFile, ApplicationRuntimeFileDownload } from '@/shared/contracts/application'

export const runtimeFilesQueryKey = (scope: string, path: string) => ['runtime-files', scope, path] as const

const runtimeFilesUrl = (appId: string, path: string) => {
  const query = new URLSearchParams({ path })
  return `/api/bff/devices/${encodeURIComponent(appId)}/runtime/files?${query.toString()}`
}

export const useRuntimeFileBrowser = (appId: string, scope: string) => {
  const failureText = useFailureText()
  const queryClient = useQueryClient()
  const [currentPath, setCurrentPath] = useState(runtimeDownloadsPath)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedFile, setSelectedFile] = useState<ApplicationRuntimeFile | null>(null)
  const [sort, setSort] = useState<RuntimeFileSort>('name')
  const [sortDirection, setSortDirection] = useState<RuntimeFileSortDirection>('asc')
  const inFlightDownloads = useRef(new Map<string, string>())
  const [pendingDownloads, setPendingDownloads] = useState(() => new Map<string, string>())

  const filesQuery = useQuery<ApplicationRuntimeFile[], Error>({
    queryKey: runtimeFilesQueryKey(scope, currentPath),
    queryFn: ({ signal }) => getBff(runtimeFilesUrl(appId, currentPath), signal),
    gcTime: 5 * 60 * 1000,
    staleTime: 10_000,
    retry: 1
  })

  const files = useMemo(
    () =>
      filterAndSortRuntimeFiles({
        files: filesQuery.data ?? [],
        query: searchQuery,
        sort,
        direction: sortDirection
      }),
    [filesQuery.data, searchQuery, sort, sortDirection]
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
        queryKey: runtimeFilesQueryKey(scope, path),
        queryFn: ({ signal }) => getBff<ApplicationRuntimeFile[]>(runtimeFilesUrl(appId, path), signal),
        staleTime: 10_000
      }),
    [appId, scope, queryClient]
  )

  const updateParentCache = useCallback(
    (path: string, update: (files: ApplicationRuntimeFile[]) => ApplicationRuntimeFile[]) => {
      queryClient.setQueryData<ApplicationRuntimeFile[]>(runtimeFilesQueryKey(scope, path), current =>
        update(current ?? [])
      )
    },
    [scope, queryClient]
  )

  const createDirectory = useCallback(
    async (name: string) => {
      try {
        const created = unwrapActionResult(await createApplicationRuntimeDirectoryAction(appId, currentPath, name))
        updateParentCache(currentPath, current => [...current, created])
        toast({
          title: 'Folder created',
          description: `${created.name} is available in ${currentPath}.`,
          variant: 'success'
        })
        return true
      } catch (error) {
        failureText.toast('Could not create folder', error)
        return false
      }
    },
    [failureText, appId, currentPath, updateParentCache]
  )

  const renameFile = useCallback(
    async (entry: ApplicationRuntimeFile, name: string) => {
      try {
        const renamed = unwrapActionResult(await renameApplicationRuntimeFileAction(appId, entry.path, name))
        updateParentCache(currentPath, current =>
          current.map(candidate => (candidate.path === entry.path ? renamed : candidate))
        )
        setSelectedFile(current => (current?.path === entry.path ? renamed : current))
        if (entry.type === 'directory') {
          void queryClient.invalidateQueries({ queryKey: ['runtime-files', scope] })
        }
        toast({ title: 'Item renamed', description: `${entry.name} is now ${renamed.name}.` })
        return renamed
      } catch (error) {
        failureText.toast('Could not rename item', error)
        return null
      }
    },
    [failureText, appId, scope, currentPath, queryClient, updateParentCache]
  )

  const deleteFile = useCallback(
    async (entry: ApplicationRuntimeFile) => {
      try {
        unwrapActionResult(await deleteApplicationRuntimeFileAction(appId, entry.path))
        updateParentCache(currentPath, current => current.filter(candidate => candidate.path !== entry.path))
        setSelectedFile(current => (current?.path === entry.path ? null : current))
        if (entry.type === 'directory') {
          void queryClient.invalidateQueries({ queryKey: ['runtime-files', scope] })
        }
        toast({
          title: 'Item deleted',
          description: `${entry.name} was permanently deleted.`,
          variant: 'success'
        })
        return true
      } catch (error) {
        failureText.toast('Could not delete item', error)
        return false
      }
    },
    [failureText, appId, scope, currentPath, queryClient, updateParentCache]
  )

  /** Deletes each entry with its own request, reports one summary and keeps the entries that failed selected. */
  const deleteFiles = useCallback(
    async (entries: readonly ApplicationRuntimeFile[]) => {
      const folder = currentPath
      const items = entries.map(entry => ({ id: entry.path, entry }))
      const { succeededIds } = await runBulkAction(
        failureText,
        items,
        ({ entry }) => deleteApplicationRuntimeFileAction(appId, entry.path),
        {
          successTitle: entries.length === 1 ? 'Item deleted' : `${entries.length} items deleted`,
          failureTitle: 'Some items could not be deleted'
        }
      )
      updateParentCache(folder, current => current.filter(candidate => !succeededIds.has(candidate.path)))
      setSelectedFile(current => (current && succeededIds.has(current.path) ? null : current))
      deselect(succeededIds)
      void queryClient.invalidateQueries({ queryKey: ['runtime-files', scope] })
      return succeededIds
    },
    [failureText, appId, scope, currentPath, deselect, queryClient, updateParentCache]
  )

  const downloadFile = useCallback(
    async (entry: ApplicationRuntimeFile) => {
      if (entry.type !== 'file') return
      const key = entry.path
      const inFlight = inFlightDownloads.current
      if (inFlight.has(key)) return
      inFlight.set(key, entry.name)
      setPendingDownloads(new Map(inFlight))
      try {
        const query = new URLSearchParams({ path: entry.path })
        const download = await getBff<ApplicationRuntimeFileDownload>(
          `/api/bff/devices/${encodeURIComponent(appId)}/runtime/files/download?${query.toString()}`
        )
        downloadDataUrl(download.dataUrl, download.name)
      } catch (error) {
        failureText.toast('Could not download file', error)
      } finally {
        inFlight.delete(key)
        setPendingDownloads(new Map(inFlight))
      }
    },
    [failureText, appId]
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
    folderEntries: filesQuery.data ?? [],
    hasLoadedFiles: filesQuery.data !== undefined,
    isDownloading,
    downloadingNames: [...pendingDownloads.values()],
    isRefreshing: filesQuery.isFetching && filesQuery.data !== undefined,
    navigateTo,
    prefetchPath,
    refresh: filesQuery.refetch,
    refreshResult: { version: filesQuery.dataUpdatedAt, succeeded: !filesQuery.error },
    renameFile,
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
