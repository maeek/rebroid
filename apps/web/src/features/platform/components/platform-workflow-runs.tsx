import { IconArrowRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

const workflowRunHistoryHref = pagePath('/automations/runs')

/** The administrator's queued and running workflow runs. */
export const PlatformWorkflowRunsContent = ({
  snapshot,
  error = false,
  requestId,
  loading = false
}: {
  snapshot?: PlatformOperationsSnapshot | null
  error?: boolean
  requestId?: string
  loading?: boolean
}) => {
  const t = useTranslations('platform.overview')
  const count = snapshot?.activeRunCount ?? 0
  let body = (
    <div
      role='status'
      aria-label={t('runs.loading')}
      className='grid gap-2'
    >
      <Skeleton className='h-8 w-24' />
      <Skeleton className='h-4 w-40' />
    </div>
  )
  if (error && !snapshot) {
    body = (
      <Notice
        tone='warning'
        title={t('runs.unavailable')}
        description={t('refreshHint')}
        requestId={requestId}
      />
    )
  } else if (snapshot && !loading) {
    body = (
      <>
        <p className='flex items-baseline gap-2'>
          <span className='text-3xl leading-none font-medium tabular-nums'>{count}</span>
          <span className='text-sm text-foreground-muted'>{t('runs.active', { count })}</span>
        </p>
        {snapshot.activeRuns.length ? (
          <ul className='-my-1'>
            {snapshot.activeRuns.map(run => (
              <li
                key={run.id}
                className='flex min-w-0 items-center justify-between gap-3'
              >
                <ResourceLink
                  href={run.href}
                  className='inline-flex min-h-10 min-w-0 items-center text-sm'
                >
                  <span className='truncate'>{run.name}</span>
                </ResourceLink>
                <span className='shrink-0 text-xs text-foreground-muted'>{run.impact}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-foreground-muted'>{t('runs.none')}</p>
        )}
      </>
    )
  }
  return (
    <Section
      surface='panel'
      title={t('runs.title')}
      className='min-w-0'
      contentClassName='gap-3'
      titleClassName='items-center'
      headingSpacing='compact'
      actions={
        <ResourceLink
          href={workflowRunHistoryHref}
          className='-my-2.5 inline-flex min-h-11 items-center gap-1 text-sm'
        >
          {t('runs.history')}
          <IconArrowRight
            aria-hidden
            className='size-4'
          />
        </ResourceLink>
      }
    >
      {body}
    </Section>
  )
}
