'use client'

import { useState } from 'react'
import { IconDownload, IconRestore, IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { backupDownloadHref, type BackupFile } from '@/shared/contracts/backups'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { backupContentsSummary } from './model/backup-presentation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const newestFirst: SortingState = [{ id: 'createdAt', desc: true }]

const createdAt = (file: BackupFile) => file.manifest?.createdAt ?? file.modifiedAt

const skippedSummary = (file: BackupFile) => {
  const skipped = file.manifest?.skippedDevices ?? []
  if (!skipped.length) return { text: 'None', title: undefined }
  return {
    text: skipped.length === 1 ? '1 device' : `${skipped.length} devices`,
    title: skipped.map(device => `${device.name}: ${device.message}`).join('\n')
  }
}

const DownloadLink = ({ file }: { file: BackupFile }) => {
  const label = `Download ${file.fileName}`
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          asChild
          variant='ghost'
          size='icon-sm'
        >
          <a
            href={backupDownloadHref(file.fileName)}
            download={file.fileName}
            aria-label={label}
          >
            <IconDownload
              aria-hidden
              className='size-4'
            />
          </a>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

const backupColumns: DataGridColumnDef<BackupFile>[] = [
  {
    id: 'fileName',
    accessorFn: file => file.fileName,
    header: 'Backup',
    size: 280,
    enableHiding: false,
    meta: { label: 'Backup', compactSlot: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row: { original: file } }) => (
      <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
        <span className='truncate font-medium text-foreground'>{file.fileName}</span>
        <span className='truncate text-xs text-foreground-muted'>
          {file.manifest ? backupContentsSummary(file.manifest.options) : 'Not a readable Rebroid backup'}
          {file.manifest && !file.manifest.passphraseProtected ? ' · No passphrase' : null}
        </span>
      </div>
    )
  },
  {
    id: 'createdAt',
    accessorFn: file => Date.parse(createdAt(file)),
    header: 'Created',
    size: 112,
    meta: { label: 'Created', kind: 'time', compactSlot: 'details', skeleton: { kind: 'text' } },
    cell: ({ row: { original: file } }) => <DataGridTime value={createdAt(file)} />
  },
  {
    id: 'sizeBytes',
    accessorFn: file => file.sizeBytes,
    header: 'Size',
    size: 96,
    meta: { label: 'Size', kind: 'bytes', compactSlot: 'details', skeleton: { kind: 'text', width: 'w-16' } },
    cell: ({ row: { original: file } }) => formatBytes(file.sizeBytes)
  },
  {
    id: 'rebroidVersion',
    accessorFn: file => file.manifest?.rebroidVersion ?? '',
    header: 'Version',
    size: 104,
    meta: {
      label: 'Version',
      compactSlot: 'details',
      showCompactLabel: true,
      skeleton: { kind: 'text', width: 'w-16' }
    },
    cell: ({ row: { original: file } }) =>
      file.manifest ? file.manifest.rebroidVersion : <span className='text-foreground-subtle'>—</span>
  },
  {
    id: 'skippedDevices',
    accessorFn: file => file.manifest?.skippedDevices.length ?? 0,
    header: 'Skipped',
    size: 112,
    meta: { label: 'Skipped devices', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
    cell: ({ row: { original: file } }) => {
      const { text, title } = skippedSummary(file)
      return (
        <span
          title={title}
          className={title ? 'text-warning' : 'text-foreground-muted'}
        >
          {text}
        </span>
      )
    }
  }
]

export const BackupFilesGrid = ({
  files,
  loading = false,
  restoreDisabled = false,
  onDelete,
  onRestore
}: {
  files: BackupFile[]
  loading?: boolean
  /** A backup is running, so a restore would be refused. */
  restoreDisabled?: boolean
  onDelete: (file: BackupFile) => Promise<void>
  onRestore: (file: BackupFile) => void
}) => {
  const [pendingDelete, setPendingDelete] = useState<BackupFile | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string>()
  const confirmDelete = async () => {
    if (!pendingDelete) return
    setDeleting(true)
    setDeleteError(undefined)
    try {
      await onDelete(pendingDelete)
      setPendingDelete(null)
    } catch (error) {
      setDeleteError(getDisplayErrorMessage(error, 'Could not delete the backup.'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <DataGrid
        columns={backupColumns}
        data={files}
        fillPage
        getRowId={file => file.fileName}
        sorting={newestFirst}
        minWidth='48rem'
        loading={loading ? { rowCount: 3, rowMenu: true } : false}
        emptyState={
          <DataGridEmptyState
            artwork='files'
            artworkSize='page'
            title='No backups yet'
            description='Create a backup, or upload one made on another host.'
          />
        }
        rowQuickAction={({ original: file }) => <DownloadLink file={file} />}
        rowContextMenu={({ original: file }) => (
          <>
            <ContextMenuItem onSelect={() => window.location.assign(backupDownloadHref(file.fileName))}>
              <IconDownload className='size-4' />
              Download
            </ContextMenuItem>
            {file.manifest ? (
              <ContextMenuItem
                disabled={restoreDisabled}
                onSelect={() => onRestore(file)}
              >
                <IconRestore className='size-4' />
                Restore
              </ContextMenuItem>
            ) : null}
            <ContextMenuItem
              variant='danger'
              onSelect={() => setPendingDelete(file)}
            >
              <IconTrash className='size-4' />
              Delete
            </ContextMenuItem>
          </>
        )}
      />
      <ConfirmMutationDialog
        open={pendingDelete !== null}
        title='Delete this backup?'
        description={
          pendingDelete
            ? `${pendingDelete.fileName} is removed from the backups directory. This cannot be undone.`
            : 'The backup is removed from the backups directory. This cannot be undone.'
        }
        confirmLabel='Delete backup'
        pendingLabel='Deleting…'
        pending={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onOpenChange={open => {
          if (!open) {
            setPendingDelete(null)
            setDeleteError(undefined)
          }
        }}
      />
    </>
  )
}
