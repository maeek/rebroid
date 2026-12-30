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

const outcomeTitle = {
  failed: 'failedNotRestarted',
  cancelled: 'cancelledNotRestarted',
  completed: 'createdNotRestarted'
} as const

/**
 * The devices that the newest backup could not start again. The grid row shows the rest: the progress, the new file or
 * why the backup failed.
 */
export const BackupOutcomeNotice = ({ job, onDismiss }: { job: BackupJob; onDismiss: () => void }) => {
  const t = useTranslations('settingsBackups.jobNotice')
  if (job.devicesNotRestarted.length === 0) return null
  const outcome = job.status === 'failed' || job.status === 'cancelled' ? job.status : 'completed'
  return (
    <Notice
      tone='warning'
      title={t(outcomeTitle[outcome], { devices: t('notRestarted', { count: job.devicesNotRestarted.length }) })}
      actions={
        <Button
          size='sm'
          variant='ghost'
          onClick={onDismiss}
        >
          {t('dismiss')}
        </Button>
      }
    >
      <DeviceMessageList devices={job.devicesNotRestarted} />
    </Notice>
  )
}
