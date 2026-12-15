'use client'

import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import type { BackupJob } from '@/shared/contracts/backups'

const deviceMessageList = (devices: ReadonlyArray<{ key: string; name: string; message: string }>) => (
  <ul className='mt-1 grid gap-0.5 text-foreground-muted'>
    {devices.map(device => (
      <li key={device.key}>
        <span className='font-medium text-foreground'>{device.name}</span>: {device.message}
      </li>
    ))}
  </ul>
)

const notRestartedCount = (count: number) =>
  count === 1 ? '1 device was not started again' : `${count} devices were not started again`

/** Devices the job stopped and could not start again, for example because their owner is at the open-device limit. */
const notRestartedList = (job: BackupJob) =>
  job.devicesNotRestarted.length
    ? deviceMessageList(job.devicesNotRestarted.map(device => ({ ...device, key: device.deviceId })))
    : null

const notRestartedTitle = (job: BackupJob) => {
  const count = notRestartedCount(job.devicesNotRestarted.length)
  if (job.status === 'cancelled') return `Backup cancelled; ${count}`
  return `Backup created; ${count}`
}

/**
 * What the newest finished backup needs the administrator to see. The grid row shows the progress and the new
 * file, so a clean backup needs no notice; a failure, or devices left stopped, does.
 */
const backupOutcomeNeedsNotice = (job: BackupJob) => job.status === 'failed' || job.devicesNotRestarted.length > 0

/** The failure of the newest backup job, or the devices it could not start again. */
export const BackupOutcomeNotice = ({ job, onDismiss }: { job: BackupJob; onDismiss: () => void }) => {
  if (!backupOutcomeNeedsNotice(job)) return null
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
        {job.devicesNotRestarted.length ? (
          <>
            <p className='mt-1'>{notRestartedCount(job.devicesNotRestarted.length)}:</p>
            {notRestartedList(job)}
          </>
        ) : null}
      </Notice>
    )
  return (
    <Notice
      tone='warning'
      title={notRestartedTitle(job)}
      actions={dismiss}
    >
      {notRestartedList(job)}
    </Notice>
  )
}
