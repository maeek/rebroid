import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Switch } from '@/components/ui/switch'
import { LogsConsole } from '@/shared/ui/logs/logs-console'
import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

export const BuildLogs = ({
  job,
  running,
  output = job.logTail
}: {
  job: ContainerImageBuildJob
  running: boolean
  output?: string
}) => {
  const short = !running && output.length < 180 && output.split('\n').length <= 3
  const [follow, setFollow] = useState(true)
  const t = useTranslations('platformImageBuilder.logs')
  return (
    <LogsConsole
      className={
        short
          ? 'h-56 w-full max-w-full [contain:inline-size]'
          : 'h-[clamp(22rem,42dvh,34rem)] w-full max-w-full [contain:inline-size] max-sm:h-[clamp(19rem,50dvh,27rem)]'
      }
      output={{
        label: t('title'),
        follow: follow && (running || job.status === 'failed'),
        defaultWrap: true,
        className: 'max-w-full min-w-0 overscroll-contain'
      }}
      statusBar={{ showCollectedAt: false }}
      log={{ output, collectedAt: job.updatedAt }}
      emptyMessage={running ? t('waiting') : t('empty')}
      filters={
        running ? (
          <label
            htmlFor='follow-build-logs'
            className='inline-flex items-center gap-3 text-sm text-foreground-muted'
          >
            <Switch
              id='follow-build-logs'
              checked={follow}
              onCheckedChange={setFollow}
            />
            <span>{t.rich('follow', { hint: chunks => <span className='max-sm:sr-only'>{chunks}</span> })}</span>
          </label>
        ) : undefined
      }
    />
  )
}
