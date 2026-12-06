import { Skeleton } from '@/components/ui/skeleton'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { useActivityData } from '../activity-context'
import { metricNumber } from '../activity-format'

export const ActivitySummary = () => {
  const { result, auditRetentionDays, application, loading } = useActivityData()
  return (
    <div className='@container'>
      <dl
        aria-label='Activity summary'
        aria-busy={loading}
        className='grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-x-4 gap-y-3 rounded-panel bg-surface-panel px-4 py-3 text-sm tabular-nums @md:flex @md:flex-wrap @md:gap-x-8 [&_dt]:text-xs [&_dt]:text-foreground-muted [&_dd]:mt-0.5 [&_dd]:flex [&_dd]:min-h-5 [&_dd]:items-center [&_dd]:font-medium'
      >
        <div>
          <dt>Matching events</dt>
          <dd className='text-lg leading-6'>
            {loading ? <Skeleton className='my-1 h-4 w-10' /> : metricNumber(result.total)}
          </dd>
        </div>
        <div>
          <dt>Failed</dt>
          <dd className={result.summary.failure ? 'text-lg leading-6 text-danger' : 'text-lg leading-6'}>
            {loading ? <Skeleton className='my-1 h-4 w-8' /> : metricNumber(result.summary.failure)}
          </dd>
        </div>
        <div className={application ? 'col-span-2' : undefined}>
          <dt>Latest event</dt>
          <dd>
            {loading ? (
              <Skeleton className='h-4 w-32 max-w-full' />
            ) : (
              <DateTimeValue
                value={result.summary.lastEventAt}
                className='text-sm text-foreground'
                compact
                showSeconds
                emptyLabel='No events recorded'
              />
            )}
          </dd>
        </div>
        {!application && (
          <div>
            <dt>Retention</dt>
            <dd>
              {loading ? (
                <Skeleton className='h-4 w-14' />
              ) : (
                `${metricNumber(auditRetentionDays)} ${auditRetentionDays === 1 ? 'day' : 'days'}`
              )}
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}
