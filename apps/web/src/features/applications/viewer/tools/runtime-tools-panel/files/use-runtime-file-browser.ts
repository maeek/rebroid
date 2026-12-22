'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  createApplicationRuntimeDirectoryAction,
  deleteApplicationRuntimeFileAction,
  deleteApplicationRuntimeFilesAction,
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
  const t = useTranslations('viewer.files.toasts')
  const locale = useLocale()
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
        direction: sortDirection,
        locale
      }),
    [filesQuery.data, searchQuery, sort, sortDirection, locale]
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
    [failureText, appId, currentPath, t, updateParentCache]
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
        toast({ title: t('renamed'), description: t('renamedDescription', { from: entry.name, to: renamed.name }) })
        return renamed
      } catch (error) {
        failureText.toast(t('renameFailed'), error)
        return null
      }
    },
    [failureText, appId, scope, currentPath, queryClient, t, updateParentCache]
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
    [failureText, appId, scope, currentPath, queryClient, t, updateParentCache]
  )

  /** Deletes the entries, reports one summary and keeps the entries that failed selected. */
  const deleteFiles = useCallback(
    async (entries: readonly ApplicationRuntimeFile[]) => {
      const folder = currentPath
      const { succeededIds } = await runBulkAction(
        failureText,
        entries.map(entry => ({ id: entry.path })),
        items =>
          deleteApplicationRuntimeFilesAction(
            appId,
            items.map(item => item.id)
          ),
        {
          successTitle: t('deleted', { count: entries.length }),
          failureTitle: t('bulkDeleteFailed')
        }
      )
      updateParentCache(folder, current => current.filter(candidate => !succeededIds.has(candidate.path)))
      setSelectedFile(current => (current && succeededIds.has(current.path) ? null : current))
      deselect(succeededIds)
      void queryClient.invalidateQueries({ queryKey: ['runtime-files', scope] })
      return succeededIds
    },
    [failureText, appId, scope, currentPath, deselect, queryClient, t, updateParentCache]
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
        failureText.toast(t('downloadFailed'), error)
      } finally {
        inFlight.delete(key)
        setPendingDownloads(new Map(inFlight))
      }
    },
    [failureText, appId, t]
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
