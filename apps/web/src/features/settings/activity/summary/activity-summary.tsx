import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { useActivityData } from '../activity-context'

export const ActivitySummary = () => {
  const t = useTranslations('settingsActivity.summary')
  const { number } = useFormatters()
  const { result, auditRetentionDays, application, loading } = useActivityData()
  return (
    <div className='@container'>
      <dl
        aria-label={t('label')}
        aria-busy={loading}
        className='grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-x-4 gap-y-3 rounded-panel bg-surface-panel px-4 py-3 text-sm tabular-nums @md:flex @md:flex-wrap @md:gap-x-8 [&_dt]:text-xs [&_dt]:text-foreground-muted [&_dd]:mt-0.5 [&_dd]:flex [&_dd]:min-h-5 [&_dd]:items-center [&_dd]:font-medium'
      >
        <div>
          <dt>{t('matching')}</dt>
          <dd className='text-lg leading-6'>
            {loading ? <Skeleton className='my-1 h-4 w-10' /> : number(result.total)}
          </dd>
        </div>
        <div>
          <dt>{t('failed')}</dt>
          <dd className={result.summary.failure ? 'text-lg leading-6 text-danger' : 'text-lg leading-6'}>
            {loading ? <Skeleton className='my-1 h-4 w-8' /> : number(result.summary.failure)}
          </dd>
        </div>
        <div className={application ? 'col-span-2' : undefined}>
          <dt>{t('latest')}</dt>
          <dd>
            {loading ? (
              <Skeleton className='h-4 w-32 max-w-full' />
            ) : (
              <DateTimeValue
                value={result.summary.lastEventAt}
                className='text-sm text-foreground'
                compact
                showSeconds
                emptyLabel={t('noEvents')}
              />
            )}
          </dd>
        </div>
        {!application && (
          <div>
            <dt>{t('retention')}</dt>
            <dd>{loading ? <Skeleton className='h-4 w-14' /> : t('retentionDays', { days: auditRetentionDays })}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}
