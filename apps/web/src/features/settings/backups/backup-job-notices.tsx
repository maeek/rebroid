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

const deviceMessageList = (devices: ReadonlyArray<{ key: string; name: string; message: string }>) => (
  <ul className='mt-1 grid gap-0.5 text-foreground-muted'>
    {devices.map(device => (
      <li key={device.key}>
        <span className='font-medium text-foreground'>{device.name}</span>: {device.message}
      </li>
    ))}
  </ul>
)

const skippedList = (job: BackupJob) =>
  job.skippedDevices.length
    ? deviceMessageList(job.skippedDevices.map(device => ({ ...device, key: device.applicationId })))
    : null

const notRestartedCount = (count: number) =>
  count === 1 ? '1 device was not started again' : `${count} devices were not started again`

/** Devices the job stopped and could not start again, for example because their owner is at the open-device limit. */
const notRestartedSection = (job: BackupJob, lead: boolean) =>
  job.devicesNotRestarted.length ? (
    <>
      {lead ? <p className='mt-1'>{notRestartedCount(job.devicesNotRestarted.length)}:</p> : null}
      {deviceMessageList(job.devicesNotRestarted.map(device => ({ ...device, key: device.deviceId })))}
    </>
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
      >
        {notRestartedSection(job, true)}
      </Notice>
    )
  if (job.status === 'cancelled')
    return (
      <Notice
        tone='info'
        title='Backup cancelled'
        description='No partial file was kept.'
        actions={dismiss}
      >
        {notRestartedSection(job, true)}
      </Notice>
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
        {notRestartedSection(job, true)}
      </Notice>
    )
  if (job.devicesNotRestarted.length)
    return (
      <Notice
        tone='warning'
        title={`Backup created; ${notRestartedCount(job.devicesNotRestarted.length)}`}
        description={job.fileName ? `${job.fileName} is ready to download.` : undefined}
        actions={dismiss}
      >
        {notRestartedSection(job, false)}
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
