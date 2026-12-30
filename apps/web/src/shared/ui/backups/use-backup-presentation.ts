import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatBytes } from '@/lib/format-bytes'
import type { Locale } from '@/i18n/locales'
import type { BackupJob, BackupJobPhase, BackupOptions } from '@/shared/contracts/backups'

const phaseKeys = {
  awaiting_web_snapshot: 'awaitingWebSnapshot',
  preparing: 'preparing',
  stopping_devices: 'stoppingDevices',
  databases: 'databases',
  apks: 'apks',
  volumes: 'volumes',
  finalizing: 'finalizing',
  starting_devices: 'startingDevices',
  done: 'done'
} as const satisfies Record<BackupJobPhase, string>

// The rate settles after a few seconds; before that a time left would jump around.
const minimumRateWindowMs = 10_000

/** What a backup holds and the running job's progress, in the active language. Sizes and times follow the locale. */
export const useBackupPresentation = () => {
  const t = useTranslations('sharedModel.backup')
  const locale: Locale = useLocale()
  return useMemo(() => {
    const compactBytes = (bytes: number) => formatBytes(bytes, { precision: 'compact', locale })

    const formatTimeLeft = (seconds: number) => {
      if (seconds < 60) return t('progress.timeLeftUnderMinute')
      if (seconds < 90 * 60) return t('progress.timeLeftMinutes', { minutes: Math.ceil(seconds / 60) })
      return t('progress.timeLeftHours', { hours: Math.round(seconds / 3600) })
    }

    const contentsSummary = (options: BackupOptions) => {
      const parts: string[] = []
      if (options.includeDeviceData) {
        parts.push(options.skipUserFiles ? t('contents.deviceDataWithoutUserFiles') : t('contents.deviceData'))
        if (options.profiles === 'active') parts.push(t('contents.activeProfiles'))
      } else {
        parts.push(t('contents.configuration'))
      }
      if (options.includeApks) parts.push(t('contents.uploads'))
      if (options.includeExternalAdbKey) parts.push(t('contents.externalAdbKey'))
      return parts.join(' · ')
    }

    /**
     * The running job in one line: phase, bytes written and the time left at the rate so far. The estimate is
     * an upper bound (the databases are measured uncompressed), so a backup usually finishes before it.
     */
    const jobProgressText = (job: BackupJob, now: number) => {
      const parts = [t(`phase.${phaseKeys[job.phase]}`)]
      if (job.bytesWritten <= 0) return parts.join(' · ')
      const estimate = job.estimatedBytes ?? 0
      if (estimate <= job.bytesWritten) {
        parts.push(t('progress.written', { written: compactBytes(job.bytesWritten) }))
        if (estimate > 0) parts.push(t('progress.finishing'))
        return parts.join(' · ')
      }
      parts.push(
        t('progress.withEstimate', { written: compactBytes(job.bytesWritten), estimate: compactBytes(estimate) })
      )
      const elapsedMs = job.startedAt ? now - Date.parse(job.startedAt) : 0
      if (elapsedMs >= minimumRateWindowMs)
        parts.push(formatTimeLeft(((estimate - job.bytesWritten) / job.bytesWritten) * (elapsedMs / 1000)))
      return parts.join(' · ')
    }

    return { contentsSummary, jobProgressText }
  }, [t, locale])
}
