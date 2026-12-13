'use client'

import { IconDownload } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { backupDownloadHref, type BackupJob } from '@/shared/contracts/backups'
import { backupJobProgress, backupJobProgressText } from './model/backup-presentation'

const stoppedDevicesText = (count: number) =>
  `${count === 1 ? '1 device was' : `${count} devices were`} stopped for the backup and start${count === 1 ? 's' : ''} again when it ends.`

const runningBackupNextStep = 'You can keep using Rebroid; the file appears in the list when it is done.'

export const ActiveBackupNotice = ({
  job,
  now,
  cancelling,
  onCancel
}: {
  job: BackupJob
  /** When the job was read, for the time left. */
  now: number
  cancelling: boolean
  onCancel: () => void
}) => (
  <Notice
    tone='info'
    title='Backup in progress'
    description={`${backupJobProgressText(job, now)}. ${runningBackupNextStep}`}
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
    {job.stoppedDeviceIds.length ? (
      <p className='mt-1 text-foreground-muted'>{stoppedDevicesText(job.stoppedDeviceIds.length)}</p>
    ) : null}
  </Notice>
)

/** Downloads the finished file; it also stays in the backups directory on the host. */
const DownloadBackupButton = ({ fileName }: { fileName: string }) => (
  <Button
    asChild
    size='sm'
  >
    <a
      href={backupDownloadHref(fileName)}
      download={fileName}
    >
      <IconDownload
        aria-hidden
        className='size-4'
      />
      Download
    </a>
  </Button>
)

const readyText = (fileName: string) =>
  `${fileName} is saved in the backups directory on the host. Download it to keep a copy somewhere else.`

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
  const actions = job.fileName ? (
    <>
      <DownloadBackupButton fileName={job.fileName} />
      {dismiss}
    </>
  ) : (
    dismiss
  )
  const description = job.fileName ? readyText(job.fileName) : undefined
  if (job.skippedDevices.length)
    return (
      <Notice
        tone='warning'
        title={`Backup created without ${job.skippedDevices.length === 1 ? '1 device' : `${job.skippedDevices.length} devices`}`}
        description={description}
        actions={actions}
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
        description={description}
        actions={actions}
      >
        {notRestartedSection(job, false)}
      </Notice>
    )
  return (
    <Notice
      tone='success'
      title='Backup created'
      description={description}
      actions={actions}
    />
  )
}
