'use client'

import { useMemo, useState } from 'react'
import { IconDownload, IconFileCode, IconRestore, IconTrash, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAction } from '@/hooks/use-action'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { backupDownloadHref, type BackupFile, type BackupJob } from '@/shared/contracts/backups'
import { backupJobProgress } from '@/shared/model/backups/backup-presentation'
import { useBackupPresentation } from '@/shared/ui/backups/use-backup-presentation'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import {
  DataGridBulkActionsContext,
  DataGridBulkButtons,
  type DataGridBulkAction
} from '@/shared/ui/data-grid/data-grid-bulk-actions'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import type { Formatters } from '@/lib/formatters'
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

const emptyCell = <DataGridEmpty />

type GridTranslator = ReturnType<typeof useTranslations<'settingsBackups.grid'>>

const skippedSummary = (t: GridTranslator, file: BackupFile) => {
  const skipped = file.manifest?.skippedDevices ?? []
  const hosts = file.manifest?.definitionGapCount ?? 0
  // Only a backup of an older release skips devices, and only a newer one asks hosts.
  if (hosts) return { text: t('skippedHosts', { count: hosts }), title: t('skippedHostsHint', { count: hosts }) }
  if (!skipped.length) return { text: t('skippedNone'), title: undefined }
  return {
    text: t('skippedCount', { count: skipped.length }),
    title: skipped.map(device => `${device.name}: ${device.message}`).join('\n')
  }
}

const skippedCount = ({ manifest }: BackupFile) =>
  (manifest?.definitionGapCount ?? 0) + (manifest?.skippedDevices.length ?? 0)

const fileSummary = (
  t: GridTranslator,
  { contentsSummary }: ReturnType<typeof useBackupPresentation>,
  { manifest, newerVersion }: BackupFile
) => {
  if (manifest) return `${contentsSummary(manifest.options)}${manifest.passphraseProtected ? '' : t('noPassphrase')}`
  if (newerVersion === null) return t('notReadable')
  return newerVersion ? t('needsVersion', { version: newerVersion }) : t('madeByNewer')
}

const DownloadLink = ({ file }: { file: BackupFile }) => {
  const t = useTranslations('settingsBackups.grid')
  const label = t('download', { fileName: file.fileName })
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
  const t = useTranslations('settingsBackups.grid')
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
            {t('new')}
          </Badge>
        ) : null}
      </span>
      <span className='truncate text-xs text-foreground-muted'>{fileSummary(t, presentation, file)}</span>
    </div>
  )
}

/** A running backup in its future row: phase, progress and time left, refreshed by the page's poll. */
const RunningJobCell = ({ job, now }: { job: BackupJob; now: number }) => {
  const t = useTranslations('settingsBackups.grid')
  const presentation = useBackupPresentation()
  const percent = backupJobProgress(job)
  return (
    <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
      <span className='flex min-w-0 items-center gap-2'>
        <span className='truncate font-medium text-foreground'>
          {job.status === 'queued' ? t('queued') : t('creating')}
        </span>
        {percent !== null ? (
          <span className='shrink-0 text-xs tabular-nums text-foreground-muted'>{t('percent', { percent })}</span>
        ) : null}
      </span>
      <span className='grid min-w-0 gap-1'>
        <OperationProgress
          value={percent}
          label={t('progress')}
        />
        <span
          aria-live='polite'
          className='truncate text-xs text-foreground-muted'
        >
          {presentation.jobProgressText(job, now)}
        </span>
      </span>
    </div>
  )
}

const FailedJobCell = ({ job }: { job: BackupJob }) => {
  const t = useTranslations('settingsBackups.grid')
  const reason = job.error ?? t('writeFailed')
  return (
    <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
      <span className='truncate font-medium text-danger'>{t('failed')}</span>
      <span
        data-grid-hint={t('noPartialFile', { reason })}
        className='truncate text-xs text-foreground-muted'
      >
        {t('noPartialFile', { reason })}
      </span>
    </div>
  )
}

const JobCell = ({ job, now }: { job: BackupJob; now: number }) =>
  job.status === 'failed' ? (
    <FailedJobCell job={job} />
  ) : (
    <RunningJobCell
      job={job}
      now={now}
    />
  )

const jobSizeCell = (t: GridTranslator, formatters: Formatters, job: BackupJob) =>
  job.status === 'failed' || job.bytesWritten <= 0 ? (
    emptyCell
  ) : (
    <span className='text-foreground-muted'>{t('sizeSoFar', { size: formatters.bytes(job.bytesWritten) })}</span>
  )

const createBackupColumns = ({
  t,
  formatters,
  now,
  newFileNames
}: {
  t: GridTranslator
  formatters: Formatters
  now: number
  newFileNames: ReadonlySet<string>
}): DataGridColumnDef<BackupRow>[] => [
  {
    id: 'fileName',
    accessorFn: row => (row.kind === 'file' ? row.file.fileName : (row.job.fileName ?? t('newBackup'))),
    header: t('columns.backup'),
    size: 280,
    enableHiding: false,
    meta: { compactSlot: 'title', skeleton: { kind: 'stacked', tile: true } },
    cell: ({ row: { original: row } }) => (
      <ResourceNameCell type='backup'>
        {row.kind === 'file' ? (
          <FileNameCell
            file={row.file}
            isNew={newFileNames.has(row.file.fileName)}
          />
        ) : (
          <JobCell
            job={row.job}
            now={now}
          />
        )}
      </ResourceNameCell>
    )
  },
  {
    id: 'createdAt',
    accessorFn: row => Date.parse(rowCreatedAt(row)),
    header: t('columns.created'),
    size: 112,
    meta: { kind: 'time', compactSlot: 'details', skeleton: { kind: 'text' } },
    cell: ({ row: { original: row } }) => <DataGridTime value={rowCreatedAt(row)} />
  },
  {
    id: 'sizeBytes',
    accessorFn: row => (row.kind === 'file' ? row.file.sizeBytes : row.job.bytesWritten),
    header: t('columns.size'),
    size: 96,
    meta: {
      kind: 'bytes',
      compactSlot: 'details',
      skeleton: { kind: 'text', width: 'w-16' }
    },
    cell: ({ row: { original: row } }) =>
      row.kind === 'file' ? formatters.bytes(row.file.sizeBytes) : jobSizeCell(t, formatters, row.job)
  },
  {
    id: 'rebroidVersion',
    accessorFn: row => (row.kind === 'file' ? (row.file.manifest?.rebroidVersion ?? '') : ''),
    header: t('columns.version'),
    size: 104,
    meta: {
      mobile: 'hidden',
      skeleton: { kind: 'text', width: 'w-16' }
    },
    cell: ({ row: { original: row } }) =>
      row.kind === 'file' && row.file.manifest ? row.file.manifest.rebroidVersion : emptyCell
  },
  {
    id: 'skipped',
    accessorFn: row => (row.kind === 'file' ? skippedCount(row.file) : 0),
    header: t('columns.skipped'),
    size: 112,
    meta: {
      label: t('columns.skippedLabel'),
      compactSlot: 'details',
      showCompactLabel: true,
      skeleton: { kind: 'text' }
    },
    cell: ({ row: { original: row } }) => {
      if (row.kind === 'job') return emptyCell
      const { text, title } = skippedSummary(t, row.file)
      return (
        <span
          data-grid-hint={title}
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
  const t = useTranslations('settingsBackups.grid')
  const failed = job.status === 'failed'
  const label = failed ? t('dismissFailed') : t('cancelBackup')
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
  onDownloadDefinitions,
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
  onDownloadDefinitions: (file: BackupFile) => void
  onRestore: (file: BackupFile) => void
}) => {
  const t = useTranslations('settingsBackups.grid')
  const formatters = useFormatters()
  const [pendingDelete, setPendingDelete] = useState<BackupFile[] | null>(null)
  const { run, pending: deleting, failure, clearFailure } = useAction()
  const [storedIds, setSelectedIds] = useState<Set<string>>(new Set())
  // Files deleted elsewhere drop out of the selection.
  const selectedFiles = files.filter(file => storedIds.has(file.fileName))
  const selectedIds = new Set(selectedFiles.map(file => file.fileName))
  const bulkActions: DataGridBulkAction[] = [
    {
      id: 'delete',
      icon: IconTrash,
      label: t('deleteSelected'),
      menuLabel: t('deleteSelectedCount', { count: selectedFiles.length }),
      tone: 'danger',
      disabled: deleting,
      onSelect: () => setPendingDelete(selectedFiles)
    }
  ]
  const rows: BackupRow[] = [
    ...jobs.map(job => ({ kind: 'job' as const, job })),
    ...files.map(file => ({ kind: 'file' as const, file }))
  ]
  const columns = useMemo(
    () => createBackupColumns({ t, formatters, now: jobsReadAt, newFileNames }),
    [t, formatters, jobsReadAt, newFileNames]
  )
  const confirmDelete = async () => {
    if (!pendingDelete) return
    await run(
      async () => {
        if (pendingDelete.length === 1) {
          await onDelete(pendingDelete[0])
          setSelectedIds(current => new Set([...current].filter(name => name !== pendingDelete[0].fileName)))
        } else {
          const deleted = await onDeleteMany(pendingDelete)
          setSelectedIds(current => new Set([...current].filter(name => !deleted.has(name))))
        }
        setPendingDelete(null)
      },
      { fallback: t('deleteFailed') }
    )
  }

  return (
    <>
      <DataGridBulkActionsContext value={bulkActions}>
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
              title={t('emptyTitle')}
              description={t('emptyDescription')}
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
                  {t('dismiss')}
                </ContextMenuItem>
              ) : (
                <ContextMenuItem
                  variant='danger'
                  disabled={cancelling}
                  onSelect={() => onCancelJob(row.job)}
                >
                  <IconX className='size-4' />
                  {t('cancelBackup')}
                </ContextMenuItem>
              )
            const { file } = row
            return (
              <>
                <ContextMenuItem onSelect={() => window.location.assign(backupDownloadHref(file.fileName))}>
                  <IconDownload className='size-4' />
                  {t('downloadAction')}
                </ContextMenuItem>
                {file.manifest?.definitionCount ? (
                  <ContextMenuItem onSelect={() => onDownloadDefinitions(file)}>
                    <IconFileCode className='size-4' />
                    {t('downloadDefinitions')}
                  </ContextMenuItem>
                ) : null}
                {file.manifest ? (
                  <ContextMenuItem
                    disabledReason={restoreDisabled ? t('restoreBlocked') : null}
                    onSelect={() => onRestore(file)}
                  >
                    <IconRestore className='size-4' />
                    {t('restore')}
                  </ContextMenuItem>
                ) : null}
                <ContextMenuSeparator />
                <ContextMenuItem
                  variant='danger'
                  onSelect={() => setPendingDelete([file])}
                >
                  <IconTrash className='size-4' />
                  {t('delete')}
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridBulkActionsContext>
      <DataGridSelectionBar
        floating
        active={selectedFiles.length > 0}
        count={selectedFiles.length}
        onClear={() => setSelectedIds(new Set())}
      >
        <DataGridBulkButtons actions={bulkActions} />
      </DataGridSelectionBar>
      <ConfirmMutationDialog
        open={pendingDelete !== null}
        title={t('deleteTitle', { count: Math.max(1, pendingDelete?.length ?? 1) })}
        description={deleteDescription(t, pendingDelete)}
        confirmLabel={t('deleteConfirm', { count: Math.max(1, pendingDelete?.length ?? 1) })}
        pendingLabel={t('deleting')}
        pending={deleting}
        error={failure?.message}
        onConfirm={() => void confirmDelete()}
        onOpenChange={open => {
          if (!open) {
            setPendingDelete(null)
            clearFailure()
          }
        }}
      />
    </>
  )
}

const noFileNames: ReadonlySet<string> = new Set()

const deleteDescription = (t: GridTranslator, files: BackupFile[] | null) => {
  if (files?.length === 1) return t('deleteOneDescription', { fileName: files[0].fileName })
  if (files && files.length > 1) return t('deleteManyDescription')
  return t('deleteDescription')
}
