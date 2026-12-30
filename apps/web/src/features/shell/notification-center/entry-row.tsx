'use client'

import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconInfoCircle,
  IconLoader2,
  type Icon
} from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'
import { OperationProgress } from '@/components/ui/operation-progress'
import { focusRingClassName } from '@/components/ui/surface'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { HostName } from '@/shared/ui/host-name'
import { jobTone, type CenterEntry } from './entries'
import { jobIcons, useJobText } from './job-text'
import type { Job } from '@/shared/contracts/jobs'
import type { NotificationTone } from '@/shared/model/notifications/notification-inbox'
import motion from '@/components/ui/action-motion.module.css'

const toneIcons: Record<NotificationTone, Icon> = {
  neutral: IconInfoCircle,
  info: IconInfoCircle,
  success: IconCheck,
  warning: IconAlertTriangle,
  danger: IconAlertCircle
}

const toneClassNames: Record<NotificationTone, string> = {
  neutral: 'bg-foreground/6 text-foreground-muted',
  info: 'bg-info/16 text-info',
  success: 'bg-success/16 text-success',
  warning: 'bg-warning/18 text-warning',
  danger: 'bg-danger/16 text-danger'
}

/** What an entry is about, on the colour of how it went. A job shows its kind, and a notice only its tone. */
export const EntryTile = ({ entry }: { entry: CenterEntry }) => {
  const running = entry.type === 'job' && entry.job.state === 'running'
  const Glyph =
    entry.type === 'job' ? (jobIcons[entry.job.kind] ?? resourceIcons.maintenanceTask) : toneIcons[entry.tone]
  return (
    <span
      aria-hidden='true'
      className={cn(
        motion.control,
        'smooth-corners flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]',
        running ? 'bg-primary/14 text-primary' : toneClassNames[entry.tone]
      )}
    >
      {running ? <IconLoader2 className='size-4.5 motion-safe:animate-spin' /> : <Glyph className='size-4.5' />}
    </span>
  )
}

const EntryTime = ({ at, now }: { at: number; now: number | null }) => {
  const format = useFormatters()
  const intl = useFormatter()
  // The clock is floored to the minute, so an entry from the last few seconds can be newer than it.
  const relative = now === null ? undefined : format.relativeTime(at, Math.max(now, at))
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={intl.dateTime(at, 'short')}
      className='shrink-0 text-xs whitespace-nowrap tabular-nums text-foreground-muted'
    >
      {relative ?? format.clockTime(at)}
    </time>
  )
}

export const JobProgress = ({ job, label }: { job: Job; label: string }) => {
  const t = useTranslations('shell.notifications')
  if (job.state !== 'running' || job.done === null || !job.total) return null
  return (
    <span className='flex items-center gap-2.5 pt-1'>
      <OperationProgress
        value={(job.done / job.total) * 100}
        label={label}
        className='h-1'
      />
      <span className='shrink-0 text-xs tabular-nums text-foreground-muted'>
        {t('job.progress', { done: job.done, total: job.total })}
      </span>
    </span>
  )
}

const JobAbout = ({ job, withHost }: { job: Job; withHost: boolean }) => {
  const host = withHost && job.hostName !== null
  if (!host && job.subject === null) return null
  return (
    <span className='flex min-w-0 items-center gap-3 text-xs leading-5 text-foreground-muted'>
      {job.subject === null ? null : (
        <span
          title={job.subject}
          className='truncate'
        >
          {job.subject}
        </span>
      )}
      {host ? (
        <HostName
          hostId={job.hostId}
          name={job.hostName ?? ''}
          className='shrink-0'
        />
      ) : null}
    </span>
  )
}

/** One entry of the list. All of it is one button that opens the details. */
export const EntryRow = ({
  entry,
  now,
  withHost,
  selected,
  entering,
  onOpen
}: {
  entry: CenterEntry
  now: number | null
  /** Whether jobs of several agents are listed, so that each has to name its own. */
  withHost: boolean
  selected: boolean
  entering: boolean
  onOpen: () => void
}) => {
  const t = useTranslations('shell.notifications')
  const { titleOf, summaryOf } = useJobText()
  const job = entry.type === 'job' ? entry.job : null
  const title = entry.type === 'job' ? titleOf(entry.job) : entry.notice.title
  const summary = entry.type === 'job' ? summaryOf(entry.job) : entry.notice.description
  return (
    <li className={cn('mx-2', entering && motion.enter)}>
      <button
        type='button'
        data-entry={entry.id}
        aria-current={selected || undefined}
        className={cn(
          motion.control,
          'grid w-full cursor-pointer grid-cols-[2rem_minmax(0,1fr)] gap-3 rounded-control p-2.5 text-start hover:bg-control-hover aria-[current=true]:bg-control-hover',
          entry.unread && 'bg-foreground/4',
          focusRingClassName
        )}
        onClick={onOpen}
      >
        <EntryTile entry={entry} />
        <span className='grid min-w-0 [overflow-wrap:anywhere]'>
          <span className='flex items-center gap-2'>
            <span className='min-w-0 flex-1 text-sm leading-5 font-medium'>
              {title}
              {entry.unread ? <span className='sr-only'> {t('unread')}</span> : null}
            </span>
            {entry.unread ? (
              <span
                aria-hidden='true'
                className='size-1.5 shrink-0 rounded-full bg-primary'
              />
            ) : null}
            <EntryTime
              at={entry.at}
              now={now}
            />
          </span>
          {job ? (
            <JobAbout
              job={job}
              withHost={withHost}
            />
          ) : null}
          {summary ? (
            <span
              className={cn(
                'line-clamp-2 text-sm leading-5 text-foreground-muted',
                job && jobTone(job) === 'danger' && 'text-danger'
              )}
            >
              {summary}
            </span>
          ) : null}
          {job ? (
            <JobProgress
              job={job}
              label={title}
            />
          ) : null}
        </span>
      </button>
    </li>
  )
}
