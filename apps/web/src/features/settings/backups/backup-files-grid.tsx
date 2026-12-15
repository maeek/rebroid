'use client'

import { useMemo, useState } from 'react'
import { IconDownload, IconRestore, IconTrash, IconX } from '@tabler/icons-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { backupDownloadHref, type BackupFile, type BackupJob } from '@/shared/contracts/backups'
import { backupJobProgress } from '@/shared/model/backups/backup-presentation'
import { useBackupPresentation } from '@/shared/ui/backups/use-backup-presentation'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const newestFirst: SortingState = [{ id: 'createdAt', desc: true }]

/** A backup file, or a backup job shown in its place: running, or failed and not yet dismissed. */
type BackupRow = { kind: 'file'; file: BackupFile } | { kind: 'job'; job: BackupJob }

const jobRowIdPrefix = 'job:'
const rowId = (row: BackupRow) => (row.kind === 'file' ? row.file.fileName : `${jobRowIdPrefix}${row.job.id}`)
const isFileRowId = (id: string) => !id.startsWith(jobRowIdPrefix)

const fileCreatedAt = (file: BackupFile) => file.manifest?.createdAt ?? file.modifiedAt
const rowCreatedAt = (row: BackupRow) => (row.kind === 'file' ? fileCreatedAt(row.file) : row.job.createdAt)

const emptyCell = <span className='text-foreground-subtle'>—</span>

const stoppedDevicesText = (count: number) =>
  count === 1 ? '1 device stopped until it ends' : `${count} devices stopped until it ends`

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

const FileNameCell = ({ file, isNew }: { file: BackupFile; isNew: boolean }) => {
  const presentation = useBackupPresentation()
  return (
    <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
      <span className='flex min-w-0 items-center gap-2'>
        <span className='truncate font-medium text-foreground'>{file.fileName}</span>
        {isNew ? (
          <Badge
            variant='success'
            className='shrink-0 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300'
          >
            New
          </Badge>
        ) : null}
      </span>
      <span className='truncate text-xs text-foreground-muted'>
        {file.manifest ? presentation.contentsSummary(file.manifest.options) : 'Not a readable Rebroid backup'}
        {file.manifest && !file.manifest.passphraseProtected ? ' · No passphrase' : null}
      </span>
    </div>
  )
}

/** A running backup in its future row: phase, progress and time left, refreshed by the page's poll. */
const RunningJobCell = ({ job, now }: { job: BackupJob; now: number }) => {
  const presentation = useBackupPresentation()
  const percent = backupJobProgress(job)
  const details = [presentation.jobProgressText(job, now)]
  if (job.stoppedDeviceIds.length) details.push(stoppedDevicesText(job.stoppedDeviceIds.length))
  return (
    <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
      <span className='flex min-w-0 items-center gap-2'>
        <span className='truncate font-medium text-foreground'>
          {job.status === 'queued' ? 'Backup queued' : 'Creating backup'}
        </span>
        {percent !== null ? (
          <span className='shrink-0 text-xs tabular-nums text-foreground-muted'>{percent}%</span>
        ) : null}
      </span>
      <span className='grid min-w-0 gap-1'>
        <OperationProgress
          value={percent}
          label='Backup progress'
        />
        <span
          aria-live='polite'
          className='truncate text-xs text-foreground-muted'
        >
          {details.join(' · ')}
        </span>
      </span>
    </div>
  )
}

const FailedJobCell = ({ job }: { job: BackupJob }) => {
  const reason = job.error ?? 'The backup could not be written.'
  return (
    <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
      <span className='truncate font-medium text-danger'>Backup failed</span>
      <span
        title={reason}
        className='truncate text-xs text-foreground-muted'
      >
        {reason} No partial file was kept.
      </span>
    </div>
  )
}

const jobSizeCell = (job: BackupJob) =>
  job.status === 'failed' || job.bytesWritten <= 0 ? (
    emptyCell
  ) : (
    <span className='text-foreground-muted'>{formatBytes(job.bytesWritten)} so far</span>
  )

const createBackupColumns = ({
  now,
  newFileNames
}: {
  now: number
  newFileNames: ReadonlySet<string>
}): DataGridColumnDef<BackupRow>[] => [
  {
    id: 'fileName',
    accessorFn: row => (row.kind === 'file' ? row.file.fileName : (row.job.fileName ?? 'New backup')),
    header: 'Backup',
    size: 280,
    enableHiding: false,
    meta: { label: 'Backup', compactSlot: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row: { original: row } }) => {
      if (row.kind === 'file')
        return (
          <FileNameCell
            file={row.file}
            isNew={newFileNames.has(row.file.fileName)}
          />
        )
      return row.job.status === 'failed' ? (
        <FailedJobCell job={row.job} />
      ) : (
        <RunningJobCell
          job={row.job}
          now={now}
        />
      )
    }
  },
  {
    id: 'createdAt',
    accessorFn: row => Date.parse(rowCreatedAt(row)),
    header: 'Created',
    size: 112,
    meta: { label: 'Created', kind: 'time', compactSlot: 'details', skeleton: { kind: 'text' } },
    cell: ({ row: { original: row } }) => <DataGridTime value={rowCreatedAt(row)} />
  },
  {
    id: 'sizeBytes',
    accessorFn: row => (row.kind === 'file' ? row.file.sizeBytes : row.job.bytesWritten),
    header: 'Size',
    size: 96,
    meta: { label: 'Size', kind: 'bytes', compactSlot: 'details', skeleton: { kind: 'text', width: 'w-16' } },
    cell: ({ row: { original: row } }) => (row.kind === 'file' ? formatBytes(row.file.sizeBytes) : jobSizeCell(row.job))
  },
  {
    id: 'rebroidVersion',
    accessorFn: row => (row.kind === 'file' ? (row.file.manifest?.rebroidVersion ?? '') : ''),
    header: 'Version',
    size: 104,
    meta: {
      label: 'Version',
      compactSlot: 'details',
      showCompactLabel: true,
      skeleton: { kind: 'text', width: 'w-16' }
    },
    cell: ({ row: { original: row } }) =>
      row.kind === 'file' && row.file.manifest ? row.file.manifest.rebroidVersion : emptyCell
  },
  {
    id: 'skippedDevices',
    accessorFn: row => (row.kind === 'file' ? (row.file.manifest?.skippedDevices.length ?? 0) : 0),
    header: 'Skipped',
    size: 112,
    meta: { label: 'Skipped devices', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
    cell: ({ row: { original: row } }) => {
      if (row.kind === 'job') return emptyCell
      const { text, title } = skippedSummary(row.file)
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

const JobQuickAction = ({
  job,
  cancelling,
  onCancel,
  onDismiss
}: {
  job: BackupJob
  cancelling: boolean
  onCancel: (job: BackupJob) => void
  onDismiss: (job: BackupJob) => void
}) => {
  const failed = job.status === 'failed'
  const label = failed ? 'Dismiss failed backup' : 'Cancel backup'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={label}
          disabled={!failed && cancelling}
          onClick={() => (failed ? onDismiss(job) : onCancel(job))}
        >
          <IconX
            aria-hidden
            className='size-4'
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export const BackupFilesGrid = ({
  files,
  jobs = [],
  jobsReadAt = 0,
  newFileNames = noFileNames,
  cancelling = false,
  loading = false,
  restoreDisabled = false,
  onCancelJob = () => undefined,
  onDismissJob = () => undefined,
  onDelete,
  onDeleteMany,
  onRestore
}: {
  files: BackupFile[]
  /** Jobs shown as rows: the running backup, and a failed one until it is dismissed. */
  jobs?: BackupJob[]
  /** When the jobs were read, for the time left of a running backup. */
  jobsReadAt?: number
  /** Files created while the page was open, marked as new. */
  newFileNames?: ReadonlySet<string>
  cancelling?: boolean
  onCancelJob?: (job: BackupJob) => void
  onDismissJob?: (job: BackupJob) => void
  loading?: boolean
  /** A backup is running, so a restore would be refused. */
  restoreDisabled?: boolean
  onDelete: (file: BackupFile) => Promise<void>
  /** Deletes several backups and resolves with the names it deleted. */
  onDeleteMany: (files: BackupFile[]) => Promise<Set<string>>
  onRestore: (file: BackupFile) => void
}) => {
  const failureText = useFailureText()
  const [pendingDelete, setPendingDelete] = useState<BackupFile[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string>()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  // Files deleted elsewhere drop out of the selection.
  const selectedFiles = files.filter(file => selectedIds.has(file.fileName))
  const rows: BackupRow[] = [
    ...jobs.map(job => ({ kind: 'job' as const, job })),
    ...files.map(file => ({ kind: 'file' as const, file }))
  ]
  const columns = useMemo(() => createBackupColumns({ now: jobsReadAt, newFileNames }), [jobsReadAt, newFileNames])
  const confirmDelete = async () => {
    if (!pendingDelete) return
    setDeleting(true)
    setDeleteError(undefined)
    try {
      if (pendingDelete.length === 1) {
        await onDelete(pendingDelete[0])
        setSelectedIds(current => new Set([...current].filter(name => name !== pendingDelete[0].fileName)))
      } else {
        const deleted = await onDeleteMany(pendingDelete)
        setSelectedIds(current => new Set([...current].filter(name => !deleted.has(name))))
      }
      setPendingDelete(null)
    } catch (error) {
      setDeleteError(failureText.message(error, 'Could not delete the backup.'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <DataGrid
        columns={columns}
        data={rows}
        fillPage
        getRowId={rowId}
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
        selection={{
          selectedIds,
          onSelectedIdsChange: setSelectedIds,
          disabled: loading || deleting,
          canSelectId: isFileRowId
        }}
        rowQuickAction={({ original: row }) =>
          row.kind === 'file' ? (
            <DownloadLink file={row.file} />
          ) : (
            <JobQuickAction
              job={row.job}
              cancelling={cancelling}
              onCancel={onCancelJob}
              onDismiss={onDismissJob}
            />
          )
        }
        rowContextMenu={({ original: row }) => {
          if (row.kind === 'job')
            return row.job.status === 'failed' ? (
              <ContextMenuItem onSelect={() => onDismissJob(row.job)}>
                <IconX className='size-4' />
                Dismiss
              </ContextMenuItem>
            ) : (
              <ContextMenuItem
                variant='danger'
                disabled={cancelling}
                onSelect={() => onCancelJob(row.job)}
              >
                <IconX className='size-4' />
                Cancel backup
              </ContextMenuItem>
            )
          const { file } = row
          return (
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
              {selectedIds.has(file.fileName) && selectedFiles.length > 1 ? (
                <ContextMenuItem
                  variant='danger'
                  onSelect={() => setPendingDelete(selectedFiles)}
                >
                  <IconTrash className='size-4' />
                  Delete selected ({selectedFiles.length})
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                variant='danger'
                onSelect={() => setPendingDelete([file])}
              >
                <IconTrash className='size-4' />
                Delete
              </ContextMenuItem>
            </>
          )
        }}
      />
      <DataGridSelectionBar
        floating
        active={selectedFiles.length > 0}
        count={selectedFiles.length}
        onClear={() => setSelectedIds(new Set())}
      >
        <Button
          type='button'
          variant='danger-ghost'
          disabled={deleting}
          onClick={() => setPendingDelete(selectedFiles)}
        >
          <IconTrash className='size-4' />
          Delete selected
        </Button>
      </DataGridSelectionBar>
      <ConfirmMutationDialog
        open={pendingDelete !== null}
        title={
          pendingDelete && pendingDelete.length > 1 ? `Delete ${pendingDelete.length} backups?` : 'Delete this backup?'
        }
        description={deleteDescription(pendingDelete)}
        confirmLabel={pendingDelete && pendingDelete.length > 1 ? 'Delete backups' : 'Delete backup'}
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

const noFileNames: ReadonlySet<string> = new Set()

const deleteDescription = (files: BackupFile[] | null) => {
  if (files?.length === 1) {
    return `${files[0].fileName} is removed from the backups directory. This cannot be undone.`
  }
  if (files && files.length > 1) return 'They are removed from the backups directory. This cannot be undone.'
  return 'The backup is removed from the backups directory. This cannot be undone.'
}
