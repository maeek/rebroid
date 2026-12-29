import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { DetailFieldRow, type DetailField } from '@/shared/ui/detail-fields'

const metricsClassName = 'grid grid-cols-2 gap-4 @min-[34rem]:grid-cols-4'
const factsClassName = 'grid min-w-0 grid-cols-2 gap-x-5 @min-[40rem]:grid-cols-4'
const belowMetricsClassName = 'border-t border-surface-border/45 pt-4'

/** What matters about a resource at a glance: up to four large figures, then short facts in up to four columns. */
export const OverviewFacts = ({
  label,
  metrics = [],
  fields
}: {
  /** Names the figures, or the facts when there are no figures. */
  label: string
  metrics?: readonly { label: string; value: ReactNode }[]
  fields: readonly DetailField[]
}) => (
  <div className='@container grid min-w-0 gap-4'>
    {metrics.length ? (
      <dl
        aria-label={label}
        className={metricsClassName}
      >
        {metrics.map(metric => (
          <div
            key={metric.label}
            className='grid min-w-0 gap-1'
          >
            <dt className='text-xs font-medium text-foreground-muted'>{metric.label}</dt>
            <dd className='text-2xl leading-tight font-medium tabular-nums'>{metric.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    ) : null}
    {fields.length ? (
      <dl
        aria-label={metrics.length ? undefined : label}
        className={cn(factsClassName, 'gap-y-3', metrics.length > 0 && belowMetricsClassName)}
      >
        {fields.map(field => (
          <DetailFieldRow
            key={field.label}
            label={field.label}
            fullWidth={field.fullWidth}
            copyValue={field.copyValue}
            code={field.code}
          >
            {field.value ?? '—'}
          </DetailFieldRow>
        ))}
      </dl>
    ) : null}
  </div>
)

export const OverviewFactsLoading = ({ metrics = 0, fields = 8 }: { metrics?: number; fields?: number }) => (
  <div className='@container grid min-w-0 gap-4'>
    {metrics ? (
      <div className={metricsClassName}>
        {Array.from({ length: metrics }, (_, index) => (
          <div
            key={index}
            className='grid gap-2'
          >
            <Skeleton className='h-3 w-16' />
            <Skeleton className='h-7 w-12' />
          </div>
        ))}
      </div>
    ) : null}
    <div className={cn(factsClassName, 'gap-y-4', metrics > 0 && belowMetricsClassName)}>
      {Array.from({ length: fields }, (_, index) => (
        <div
          key={index}
          className='grid gap-2'
        >
          <Skeleton className='h-3 w-20' />
          <Skeleton className='h-4 w-3/4' />
        </div>
      ))}
    </div>
  </div>
)
