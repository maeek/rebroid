'use client'

import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { formatBytes } from '@/lib/format-bytes'
import { backupJobProgress, backupPhaseLabel } from './model/backup-presentation'
import type { BackupJob } from '@/shared/contracts/backups'

const writtenText = (job: BackupJob) =>
  job.estimatedBytes
    ? `${formatBytes(job.bytesWritten)} of about ${formatBytes(job.estimatedBytes)}`
    : `${formatBytes(job.bytesWritten)} written`

export const ActiveBackupNotice = ({
  job,
  cancelling,
  onCancel
}: {
  job: BackupJob
  cancelling: boolean
  onCancel: () => void
}) => (
  <Notice
    tone='info'
    title='Backup in progress'
    description={`${backupPhaseLabel(job.phase)} · ${writtenText(job)}${
      job.stoppedDeviceIds.length ? ' · stopped devices start again when it ends' : ''
    }`}
    actions={
      <MutationButton
        size='sm'
        variant='outline'
        pending={cancelling}
        pendingLabel='Cancelling…'
        onClick={onCancel}
      >
        Cancel backup
      </MutationButton>
    }
  >
    <OperationProgress
      className='mt-1'
      value={backupJobProgress(job)}
      label='Backup progress'
    />
  </Notice>
)

const skippedList = (job: BackupJob) =>
  job.skippedDevices.length ? (
    <ul className='mt-1 grid gap-0.5 text-foreground-muted'>
      {job.skippedDevices.map(device => (
        <li key={device.applicationId}>
          <span className='font-medium text-foreground'>{device.name}</span>: {device.message}
        </li>
      ))}
    </ul>
  ) : null

/** The result of the newest backup job once it has finished. */
export const BackupOutcomeNotice = ({ job, onDismiss }: { job: BackupJob; onDismiss: () => void }) => {
  const dismiss = (
    <Button
      size='sm'
      variant='ghost'
      onClick={onDismiss}
    >
      Dismiss
    </Button>
  )
  if (job.status === 'failed')
    return (
      <Notice
        tone='danger'
        title='Backup failed'
        description={`${job.error ?? 'The backup could not be written.'} No partial file was kept.`}
        actions={dismiss}
      />
    )
  if (job.status === 'cancelled')
    return (
      <Notice
        tone='info'
        title='Backup cancelled'
        description='No partial file was kept.'
        actions={dismiss}
      />
    )
  if (job.skippedDevices.length)
    return (
      <Notice
        tone='warning'
        title={`Backup created without ${job.skippedDevices.length === 1 ? '1 device' : `${job.skippedDevices.length} devices`}`}
        description={job.fileName ?? undefined}
        actions={dismiss}
      >
        {skippedList(job)}
      </Notice>
    )
  return (
    <Notice
      tone='success'
      title='Backup created'
      description={job.fileName ? `${job.fileName} is ready to download.` : undefined}
      actions={dismiss}
    />
  )
}
