'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import type { BackupJob } from '@/shared/contracts/backups'

const DeviceMessageList = ({
  devices
}: {
  devices: ReadonlyArray<{ deviceId: string; name: string; message: string }>
}) => {
  const t = useTranslations('settingsBackups.jobNotice')
  return (
    <ul className='mt-1 grid gap-0.5 text-foreground-muted'>
      {devices.map(device => (
        <li key={device.deviceId}>
          {t.rich('deviceMessage', {
            name: device.name,
            message: device.message,
            strong: chunks => <span className='font-medium text-foreground'>{chunks}</span>
          })}
        </li>
      ))}
    </ul>
  )
}

/** Devices the job stopped and could not start again, for example because their owner is at the open-device limit. */
const notRestartedList = (job: BackupJob) =>
  job.devicesNotRestarted.length ? <DeviceMessageList devices={job.devicesNotRestarted} /> : null

/**
 * What the newest finished backup needs the administrator to see. The grid row shows the progress and the new
 * file, so a clean backup needs no notice; a failure, or devices left stopped, does.
 */
const backupOutcomeNeedsNotice = (job: BackupJob) => job.status === 'failed' || job.devicesNotRestarted.length > 0

/** The failure of the newest backup job, or the devices it could not start again. */
export const BackupOutcomeNotice = ({ job, onDismiss }: { job: BackupJob; onDismiss: () => void }) => {
  const t = useTranslations('settingsBackups.jobNotice')
  const tGrid = useTranslations('settingsBackups.grid')
  if (!backupOutcomeNeedsNotice(job)) return null
  const devices = t('notRestarted', { count: job.devicesNotRestarted.length })
  const dismiss = (
    <Button
      size='sm'
      variant='ghost'
      onClick={onDismiss}
    >
      {t('dismiss')}
    </Button>
  )
  if (job.status === 'failed')
    return (
      <Notice
        tone='danger'
        title={t('failed')}
        description={tGrid('noPartialFile', { reason: job.error ?? tGrid('writeFailed') })}
        actions={dismiss}
      >
        {job.devicesNotRestarted.length ? (
          <>
            <p className='mt-1'>{t('notRestartedList', { devices })}</p>
            {notRestartedList(job)}
          </>
        ) : null}
      </Notice>
    )
  return (
    <Notice
      tone='warning'
      title={t(job.status === 'cancelled' ? 'cancelledNotRestarted' : 'createdNotRestarted', { devices })}
      actions={dismiss}
    >
      {notRestartedList(job)}
    </Notice>
  )
}
