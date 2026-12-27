'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { FileBrowserDialogs } from './file-browser-dialogs'
import { FileBrowserInspector } from './file-browser-inspector'
import { FileBrowserList } from './file-browser-list'
import { crumbsOf } from './file-browser-model'
import { FileBrowserToolbar } from './file-browser-toolbar'
import { FileUploadQueue } from './file-upload-queue'
import { useFileBrowser } from './use-file-browser'
import { useFileUploads } from './use-file-uploads'
import type { FileEntry, FileSource } from './file-source'

type FileActionFocus = { folder: string; path?: string }

/** The files of a source: its folders, what can be done with each entry, and the files on their way to it. */
export const FileBrowser = ({ source }: { source: FileSource }) => (
  <SourceFiles
    key={JSON.stringify(source.queryKey)}
    source={source}
  />
)

const SourceFiles = ({ source }: { source: FileSource }) => {
  const t = useTranslations('sharedUi.fileBrowser')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const fileTriggerRef = useRef<HTMLButtonElement>(null)
  const currentFolderRef = useRef<HTMLSpanElement>(null)
  const focusFolderOnNavigation = useRef(false)
  const completedFileAction = useRef<FileActionFocus | null>(null)
  const [fileActionFocus, setFileActionFocus] = useState<FileActionFocus | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [renameEntry, setRenameEntry] = useState<FileEntry | null>(null)
  const [deleteEntry, setDeleteEntry] = useState<FileEntry | null>(null)
  const [bulkDeleteEntries, setBulkDeleteEntries] = useState<FileEntry[] | null>(null)
  const browser = useFileBrowser(source)
  const uploads = useFileUploads(source)

  const crumbs = crumbsOf(
    browser.currentPath,
    browser.roots,
    source.places && [...source.places.quick, ...source.places.more]
  )
  // The folder at the top of relative paths has only a name.
  const folderName = browser.currentPath || crumbs[0].label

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
    (entry: FileEntry, trigger?: HTMLButtonElement) => {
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

  const renameAndRestoreFocus = async (entry: FileEntry, name: string) => {
    const renamed = await browser.renameFile(entry, name)
    if (!renamed) return false
    completedFileAction.current = {
      folder: currentPath,
      path: renamed.path
    }
    return true
  }

  const deleteAndRestoreFocus = async (entry: FileEntry) => {
    const index = browser.files.findIndex(file => file.path === entry.path)
    const neighbor = index >= 0 ? (browser.files[index + 1] ?? browser.files[index - 1]) : undefined
    if (!(await browser.deleteFile(entry))) return false
    completedFileAction.current = {
      folder: currentPath,
      path: neighbor?.path
    }
    return true
  }

  const deleteManyAndRestoreFocus = async (entries: FileEntry[]) => {
    const deleted = await browser.deleteFiles(entries)
    // Focus the first entry that is still there, or the folder once every entry is gone.
    completedFileAction.current = {
      folder: currentPath,
      path: entries.find(entry => !deleted.has(entry.path))?.path
    }
  }

  const openRename = (entry: FileEntry) => {
    setDetailsOpen(false)
    setRenameEntry(entry)
  }

  const openDelete = (entry: FileEntry) => {
    setDetailsOpen(false)
    setDeleteEntry(entry)
  }

  const addFiles = (files: FileList | File[]) => {
    if (!source.uploads || files.length === 0) return
    uploads.addFiles(files, browser.currentPath)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const download = source.download && ((entry: FileEntry) => void browser.downloadFile(entry))
  const rename = source.rename && openRename
  const remove = source.remove && openDelete
  const chooseFiles = source.uploads && (() => fileInputRef.current?.click())

  return (
    <>
      <FileDropZone
        className='grid gap-4'
        disabled={!source.uploads}
        onFiles={addFiles}
        description={t('destination', { path: folderName })}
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
        <FileBrowserToolbar
          places={source.places}
          crumbs={crumbs}
          currentPath={browser.currentPath}
          currentFolderRef={currentFolderRef}
          onCreateFolder={source.createFolder && (() => setCreateOpen(true))}
          onPathChange={navigateToFolder}
          onUpload={chooseFiles}
        />
        <span
          className='sr-only'
          role='status'
        >
          {browser.hasLoadedFiles
            ? t(browser.isRefreshing ? 'status.entriesRefreshing' : 'status.entries', {
                count: browser.files.length,
                path: folderName
              })
            : null}
          {!browser.hasLoadedFiles && !browser.error ? t('status.loading', { path: folderName }) : null}
        </span>
        <span
          role='status'
          aria-atomic='true'
          className='sr-only'
        >
          {downloadStatus}
        </span>
        <FileBrowserList
          key={browser.currentPath}
          listing={{
            files: browser.files,
            folderEntries: browser.folderEntries,
            loading: !browser.hasLoadedFiles && !browser.error,
            error: browser.error,
            failureText: source.failureText,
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
            onDownload: download,
            isDownloading: browser.isDownloading,
            onRename: rename,
            onDelete: remove,
            onDeleteMany: source.removeMany && setBulkDeleteEntries,
            onUpload: chooseFiles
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
        {browser.isTruncated ? (
          <p className='text-xs text-foreground-muted'>{t('truncated', { count: browser.folderEntries.length })}</p>
        ) : null}

        <FileUploadQueue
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
            <FileBrowserInspector
              entry={browser.selectedFile}
              previewUrl={source.previewUrl?.(browser.selectedFile) ?? null}
              downloading={browser.isDownloading(browser.selectedFile.path)}
              onDelete={remove}
              onDownload={download}
              onRename={rename}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <FileBrowserDialogs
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
