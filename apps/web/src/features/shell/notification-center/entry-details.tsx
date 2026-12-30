'use client'

/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to focus the scrollable output. */

import type { ReactNode } from 'react'
import { IconArrowUpRight, IconHistory } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { useFollowOutput } from '@/hooks/use-follow-output'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { HostName } from '@/shared/ui/host-name'
import { jobTone, type CenterEntry } from './entries'
import { EntryTile, JobProgress } from './entry-row'
import { jobAuditHref, jobPage, useJobText } from './job-text'
import { useJobDetails } from './use-jobs'
import type { Job, JobLine } from '@/shared/contracts/jobs'
import type { InboxNotification } from '@/shared/model/notifications/notification-inbox'
import type { Route } from 'next'

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-x-4 py-1'>
    <dt className='text-sm text-foreground-muted'>{label}</dt>
    <dd className='min-w-0 text-sm [overflow-wrap:anywhere]'>{children}</dd>
  </div>
)

const Heading = ({ entry, title, children }: { entry: CenterEntry; title: string; children?: ReactNode }) => (
  <div className='flex items-start gap-3'>
    <EntryTile entry={entry} />
    <div className='grid min-w-0 flex-1 gap-1.5 [overflow-wrap:anywhere]'>
      <h3 className='pt-1 text-base leading-6 font-medium'>{title}</h3>
      {children}
    </div>
  </div>
)

const LinkButton = ({ href, onFollow, children }: { href: Route; onFollow: () => void; children: ReactNode }) => (
  <Button
    asChild
    variant='secondary'
    size='sm'
  >
    <Link
      href={href}
      onClick={onFollow}
    >
      {children}
    </Link>
  </Button>
)

const levelClassNames: Record<string, string> = {
  success: 'text-terminal-prompt',
  warning: 'text-[hsl(var(--terminal-warning))]',
  error: 'text-terminal-danger'
}

const Output = ({ lines, leftOut, running }: { lines: readonly JobLine[]; leftOut: number; running: boolean }) => {
  const t = useTranslations('shell.notifications.details')
  const format = useFormatters()
  const { outputRef, onScroll } = useFollowOutput<HTMLOListElement>(lines, running)
  if (lines.length === 0)
    return <p className='text-sm text-foreground-muted'>{running ? t('noLinesYet') : t('noLines')}</p>
  return (
    <ol
      ref={outputRef}
      tabIndex={0}
      aria-label={t('output')}
      className='scrollbar-thin max-h-96 min-w-0 overflow-y-auto overscroll-contain rounded-control bg-terminal p-3 font-mono text-xs leading-5 text-terminal-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring'
      onScroll={onScroll}
    >
      {leftOut > 0 ? <li className='pb-1 text-terminal-muted'>{t('leftOut', { count: leftOut })}</li> : null}
      {lines.map((line, index) => (
        <li
          key={`${leftOut + index}`}
          className='flex gap-3'
        >
          <time
            dateTime={line.at}
            className='shrink-0 text-terminal-muted select-none'
          >
            {format.clockTime(new Date(line.at))}
          </time>
          <span className={cn('min-w-0 [overflow-wrap:anywhere]', levelClassNames[line.level])}>{line.text}</span>
        </li>
      ))}
    </ol>
  )
}

const stateTones = { running: 'info', succeeded: 'success', partly: 'warning', failed: 'danger' } as const

const StateBadge = ({ job }: { job: Job }) => {
  const t = useTranslations('shell.notifications.state')
  const known = job.state in stateTones || job.state === 'cancelled'
  if (!known) return null
  return <Badge variant={stateTones[job.state as keyof typeof stateTones] ?? 'neutral'}>{t(job.state)}</Badge>
}

const textOf = (lines: readonly JobLine[]) => lines.map(({ at, text }) => `${at} ${text}`).join('\n')

const JobDetailsView = ({ entry, onFollow }: { entry: CenterEntry & { type: 'job' }; onFollow: () => void }) => {
  const t = useTranslations('shell.notifications.details')
  const format = useFormatters()
  const { titleOf, summaryOf } = useJobText()
  const { data, isError, refetch } = useJobDetails(entry.id)
  // The list knows most of it, so only the lines are waited for.
  const job: Job = data ?? entry.job
  const title = titleOf(job)
  const failed = jobTone(job) === 'danger'
  const auditHref = jobAuditHref(job)
  return (
    <>
      <Heading
        entry={{ ...entry, job, tone: jobTone(job) }}
        title={title}
      >
        <div>
          <StateBadge job={job} />
        </div>
      </Heading>
      <div className='grid gap-1'>
        <p className={cn('text-sm leading-6 [overflow-wrap:anywhere]', failed && 'text-danger')}>{summaryOf(job)}</p>
        <JobProgress
          job={job}
          label={title}
        />
      </div>
      <dl className='grid'>
        {job.subject === null ? null : <Fact label={t('subject')}>{job.subject}</Fact>}
        {job.hostName === null ? null : (
          <Fact label={t('agent')}>
            <HostName
              hostId={job.hostId}
              name={job.hostName}
              linked
              onFollow={onFollow}
            />
          </Fact>
        )}
        {job.taskName === null ? null : <Fact label={t('task')}>{job.taskName}</Fact>}
        {job.startedBy ? <Fact label={t('startedBy')}>{job.startedBy.name ?? t('removedAccount')}</Fact> : null}
        <Fact label={t('started')}>{format.dateTime(job.startedAt)}</Fact>
        {job.endedAt === null ? null : (
          <Fact label={t('took')}>
            {format.duration(Math.max(0, Date.parse(job.endedAt) - Date.parse(job.startedAt)), {
              wholeSecondsFrom: 10_000,
              minutesFrom: 120_000
            })}
          </Fact>
        )}
      </dl>
      <div className='flex flex-wrap gap-2'>
        <LinkButton
          href={jobPage(job)}
          onFollow={onFollow}
        >
          {t('openPage')}
          <IconArrowUpRight className='size-4' />
        </LinkButton>
        {auditHref ? (
          <LinkButton
            href={auditHref}
            onFollow={onFollow}
          >
            <IconHistory className='size-4' />
            {t('openAudit')}
          </LinkButton>
        ) : null}
      </div>
      <section
        aria-label={t('output')}
        className='grid min-w-0 gap-2'
      >
        <div className='flex min-h-8 items-center justify-between gap-2'>
          <h4 className='text-sm font-medium'>{t('output')}</h4>
          {data && data.lines.length > 0 ? <CopyButton value={textOf(data.lines)} /> : null}
        </div>
        {data ? (
          <Output
            lines={data.lines}
            leftOut={data.linesLeftOut}
            running={data.state === 'running'}
          />
        ) : null}
        {!data && isError ? (
          <div className='flex flex-wrap items-center gap-2 text-sm text-foreground-muted'>
            {t('loadFailed')}
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => void refetch()}
            >
              {t('retry')}
            </Button>
          </div>
        ) : null}
        {data || isError ? null : <Skeleton className='h-24 rounded-control' />}
      </section>
    </>
  )
}

const NoticeDetailsView = ({ entry, onFollow }: { entry: CenterEntry & { type: 'notice' }; onFollow: () => void }) => {
  const t = useTranslations('shell.notifications.details')
  const format = useFormatters()
  const { title, description, href, page, requestId, errorCode, createdAt }: InboxNotification = entry.notice
  const target = href ?? (page as Route | undefined)
  return (
    <>
      <Heading
        entry={entry}
        title={title}
      />
      {description ? <p className='text-sm leading-6 [overflow-wrap:anywhere]'>{description}</p> : null}
      <dl className='grid'>
        <Fact label={t('time')}>{format.dateTime(createdAt)}</Fact>
        {page ? <Fact label={t('page')}>{page}</Fact> : null}
        {errorCode ? <Fact label={t('errorCode')}>{errorCode}</Fact> : null}
        {requestId ? (
          <Fact label={t('reference')}>
            <span className='inline-flex max-w-full items-center gap-1'>
              <span className='min-w-0 font-mono text-xs'>{requestId}</span>
              <CopyButton
                iconOnly
                value={requestId}
                className='-my-1.5'
              />
            </span>
          </Fact>
        ) : null}
      </dl>
      {requestId ? <p className='text-sm text-foreground-muted'>{t('referenceHint')}</p> : null}
      {target ? (
        <div>
          <LinkButton
            href={target}
            onFollow={onFollow}
          >
            {t('openPage')}
            <IconArrowUpRight className='size-4' />
          </LinkButton>
        </div>
      ) : null}
    </>
  )
}

/** All that is known about one entry. */
export const EntryDetails = ({ entry, onFollow }: { entry: CenterEntry; onFollow: () => void }) => (
  <div className='grid min-w-0 content-start gap-4 px-4 pt-1 pb-5'>
    {entry.type === 'job' ? (
      <JobDetailsView
        key={entry.id}
        entry={entry}
        onFollow={onFollow}
      />
    ) : (
      <NoticeDetailsView
        entry={entry}
        onFollow={onFollow}
      />
    )}
  </div>
)
