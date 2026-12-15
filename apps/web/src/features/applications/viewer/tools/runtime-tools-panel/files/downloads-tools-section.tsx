'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { resolveRuntimeFileAccess } from '@/shared/permissions/runtime-files'
import { StateView } from '@/shared/ui/state-view'
import { RuntimeFileDialogs } from './runtime-file-dialogs'
import { RuntimeFileInspector } from './runtime-file-inspector'
import { RuntimeFileList } from './runtime-file-list'
import { RuntimeFileToolbar } from './runtime-file-toolbar'
import { RuntimeFileUploadQueue } from './runtime-file-upload-queue'
import { useRuntimeFileBrowser } from './use-runtime-file-browser'
import { useRuntimeFileUploads } from './use-runtime-file-uploads'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'
import type { PermissionMap } from '@/shared/permissions/permissions'

type FileActionFocus = { folder: string; path?: string }

export const DownloadsToolsSection = ({ app, permissions }: { app: AppDefinition; permissions: PermissionMap }) => {
  const t = useTranslations('viewer.files')
  const { canTransferFiles, canManageFiles } = resolveRuntimeFileAccess(permissions)
  if (!canTransferFiles) return null
  if (app.status !== 'running')
    return (
      <StateView
        scope='grid'
        kind='unavailable'
        title={t('unavailable.title')}
        description={t('unavailable.description')}
      />
    )
  const scope = JSON.stringify([app.id, app.containerId, app.lastStartedAt, app.profileMode, app.profileName])
  return (
    <RuntimeFiles
      key={scope}
      appId={app.id}
      scope={scope}
      canManageFiles={canManageFiles}
    />
  )
}

const RuntimeFiles = ({ appId, scope, canManageFiles }: { appId: string; scope: string; canManageFiles: boolean }) => {
  const t = useTranslations('viewer.files')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const fileTriggerRef = useRef<HTMLButtonElement>(null)
  const currentFolderRef = useRef<HTMLSpanElement>(null)
  const focusFolderOnNavigation = useRef(false)
  const completedFileAction = useRef<FileActionFocus | null>(null)
  const [fileActionFocus, setFileActionFocus] = useState<FileActionFocus | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [renameEntry, setRenameEntry] = useState<ApplicationRuntimeFile | null>(null)
  const [deleteEntry, setDeleteEntry] = useState<ApplicationRuntimeFile | null>(null)
  const [bulkDeleteEntries, setBulkDeleteEntries] = useState<ApplicationRuntimeFile[] | null>(null)
  const browser = useRuntimeFileBrowser(appId, scope)
  const uploads = useRuntimeFileUploads(appId, scope)

  const { currentPath, downloadingNames, navigateTo, prefetchPath, setSelectedFile } = browser
  const downloadStatus =
    downloadingNames.length > 1
      ? t('status.preparingMany', { count: downloadingNames.length })
      : downloadingNames[0] && t('status.preparingOne', { name: downloadingNames[0] })
  const navigateToFolder = useCallback(
    (path: string) => {
      focusFolderOnNavigation.current = path !== currentPath
      navigateTo(path)
    },
    [currentPath, navigateTo]
  )

  useEffect(() => {
    if (!focusFolderOnNavigation.current) return
    focusFolderOnNavigation.current = false
    currentFolderRef.current?.focus()
  }, [currentPath])

  const openEntry = useCallback(
    (entry: ApplicationRuntimeFile, trigger?: HTMLButtonElement) => {
      if (entry.type === 'directory') {
        navigateToFolder(entry.path)
        return
      }
      fileTriggerRef.current = trigger ?? null
      setSelectedFile(entry)
      setDetailsOpen(true)
    },
    [navigateToFolder, setSelectedFile]
  )

  const restoreFileFocus = useCallback((found: boolean) => {
    if (!found) currentFolderRef.current?.focus()
    setFileActionFocus(null)
  }, [])

  const restoreAfterDialog = () => {
    const action = completedFileAction.current
    completedFileAction.current = null
    if (!action || action.folder !== currentPath) return
    setFileActionFocus(action)
  }

  const renameAndRestoreFocus = async (entry: ApplicationRuntimeFile, name: string) => {
    const renamed = await browser.renameFile(entry, name)
    if (!renamed) return false
    completedFileAction.current = {
      folder: currentPath,
      path: renamed.path
    }
    return true
  }

  const deleteAndRestoreFocus = async (entry: ApplicationRuntimeFile) => {
    const index = browser.files.findIndex(file => file.path === entry.path)
    const neighbor = index >= 0 ? (browser.files[index + 1] ?? browser.files[index - 1]) : undefined
    if (!(await browser.deleteFile(entry))) return false
    completedFileAction.current = {
      folder: currentPath,
      path: neighbor?.path
    }
    return true
  }

  const deleteManyAndRestoreFocus = async (entries: ApplicationRuntimeFile[]) => {
    const deleted = await browser.deleteFiles(entries)
    // Focus the first entry that is still there, or the folder once every entry is gone.
    completedFileAction.current = {
      folder: currentPath,
      path: entries.find(entry => !deleted.has(entry.path))?.path
    }
  }

  const openRename = (entry: ApplicationRuntimeFile) => {
    setDetailsOpen(false)
    setRenameEntry(entry)
  }

  const openDelete = (entry: ApplicationRuntimeFile) => {
    setDetailsOpen(false)
    setDeleteEntry(entry)
  }

  const addFiles = (files: FileList | File[]) => {
    if (files.length === 0) return
    uploads.addFiles(files, browser.currentPath)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  return (
    <>
      <FileDropZone
        className='grid gap-4'
        onFiles={addFiles}
        description={t('destination', { path: browser.currentPath })}
      >
        <Input
          ref={fileInputRef}
          type='file'
          multiple
          className='hidden'
          onChange={event => {
            if (event.target.files) addFiles(event.target.files)
          }}
        />
        <RuntimeFileToolbar
          canManageFiles={canManageFiles}
          currentPath={browser.currentPath}
          currentFolderRef={currentFolderRef}
          onCreateFolder={() => setCreateOpen(true)}
          onPathChange={navigateToFolder}
          onUpload={() => fileInputRef.current?.click()}
        />
        <span
          className='sr-only'
          role='status'
        >
          {browser.hasLoadedFiles
            ? t(browser.isRefreshing ? 'status.entriesRefreshing' : 'status.entries', {
                count: browser.files.length,
                path: browser.currentPath
              })
            : null}
          {!browser.hasLoadedFiles && !browser.error ? t('status.loading', { path: browser.currentPath }) : null}
        </span>
        <span
          role='status'
          aria-atomic='true'
          className='sr-only'
        >
          {downloadStatus}
        </span>
        <RuntimeFileList
          key={browser.currentPath}
          canManageFiles={canManageFiles}
          listing={{
            files: browser.files,
            folderEntries: browser.folderEntries,
            loading: !browser.hasLoadedFiles && !browser.error,
            error: browser.error,
            refreshing: browser.isRefreshing,
            refreshResult: browser.refreshResult,
            onRefresh: () => void browser.refresh()
          }}
          view={{
            searchQuery: browser.searchQuery,
            sort: browser.sort,
            sortDirection: browser.sortDirection,
            onSearchChange: browser.setSearchQuery,
            onSort: (sort, direction) => {
              browser.setSort(sort)
              browser.setSortDirection(direction)
            }
          }}
          actions={{
            onOpen: openEntry,
            onPrefetch: prefetchPath,
            onDownload: entry => void browser.downloadFile(entry),
            isDownloading: browser.isDownloading,
            onRename: openRename,
            onDelete: openDelete,
            onDeleteMany: setBulkDeleteEntries,
            onUpload: () => fileInputRef.current?.click()
          }}
          selection={{
            selectedIds: browser.selectedPaths,
            onSelectedIdsChange: browser.setSelectedPaths,
            disabled: bulkDeleteEntries !== null
          }}
          focus={{
            request: fileActionFocus?.folder === currentPath ? fileActionFocus : null,
            onRestored: restoreFileFocus
          }}
        />

        <RuntimeFileUploadQueue
          activeCount={uploads.activeCount}
          items={uploads.items}
          onCancel={uploads.cancel}
          onDismiss={uploads.dismiss}
          onRetry={uploads.retry}
        />
      </FileDropZone>

      <Sheet
        open={detailsOpen && browser.selectedFile !== null}
        onOpenChange={setDetailsOpen}
      >
        <SheetContent
          className='w-[min(28rem,100vw)] overflow-y-auto transform-gpu sm:max-w-none'
          finalFocus={fileTriggerRef}
        >
          <SheetHeader className='sr-only'>
            <SheetTitle>{t('inspector.title')}</SheetTitle>
            <SheetDescription>{t('inspector.description')}</SheetDescription>
          </SheetHeader>
          {browser.selectedFile ? (
            <RuntimeFileInspector
              appId={appId}
              canManageFiles={canManageFiles}
              entry={browser.selectedFile}
              downloading={browser.isDownloading(browser.selectedFile.path)}
              onDelete={openDelete}
              onDownload={entry => void browser.downloadFile(entry)}
              onRename={openRename}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <RuntimeFileDialogs
        bulkDeleteEntries={bulkDeleteEntries}
        onBulkDelete={deleteManyAndRestoreFocus}
        onBulkDeleteEntriesChange={setBulkDeleteEntries}
        createOpen={createOpen}
        deleteEntry={deleteEntry}
        renameEntry={renameEntry}
        onCreate={browser.createDirectory}
        onCreateOpenChange={setCreateOpen}
        onActionClosed={restoreAfterDialog}
        onDelete={deleteAndRestoreFocus}
        onDeleteEntryChange={setDeleteEntry}
        onRename={renameAndRestoreFocus}
        onRenameEntryChange={setRenameEntry}
      />
    </>
  )
}
