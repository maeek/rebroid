import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { Snapshot } from './docker-metrics-format'

const maxSlots = 32

/** One pill per allowed concurrent operation, filled while it runs; a plain bar past 32 slots. */
function SlotMeter({ used, limit }: { used: number; limit: number }) {
  const fill = used >= limit ? 'bg-warning' : 'bg-primary'
  if (limit > maxSlots)
    return (
      <div
        aria-hidden='true'
        className='h-2 overflow-hidden rounded-full bg-surface-band'
      >
        <div
          className={cn('h-full rounded-full', fill)}
          style={{ width: `${Math.min(used / limit, 1) * 100}%` }}
        />
      </div>
    )
  return (
    <div
      aria-hidden='true'
      className='flex h-5 gap-1'
    >
      {Array.from({ length: limit }, (_, index) => (
        <span
          key={index}
          className={cn(
            'w-1.5 shrink-0 rounded-full transition-colors duration-200 motion-reduce:transition-none',
            index < used ? fill : 'bg-foreground-muted/20'
          )}
        />
      ))}
    </div>
  )
}

/** One "right now" gauge: work in flight against its configured ceiling. */
export function LoadGauge({
  label,
  value,
  limit,
  hint,
  loading,
  warn = false
}: {
  label: string
  value?: number
  limit?: number
  hint: string
  loading: boolean
  warn?: boolean
}) {
  return (
    <Surface
      level='panel'
      className={cn('grid min-w-0 content-start gap-1.5 p-3 sm:p-4', warn && 'ring-1 ring-warning/50 ring-inset')}
    >
      <span className='text-sm font-medium text-foreground-muted'>{label}</span>
      {loading || value === undefined ? (
        <Skeleton className='h-8 w-16' />
      ) : (
        <span className='text-2xl/8 font-medium tabular-nums'>
          {value.toLocaleString()}
          {limit !== undefined && (
            <span className='text-sm font-normal text-foreground-muted'> of {limit.toLocaleString()}</span>
          )}
        </span>
      )}
      {limit !== undefined && (
        <SlotMeter
          used={value ?? 0}
          limit={limit}
        />
      )}
      <span className='text-xs/5 text-foreground-muted'>{hint}</span>
    </Surface>
  )
}

export function TotalsStrip({ data, loading }: { data: Snapshot | null; loading: boolean }) {
  const totals = data?.totals
  const cells = [
    { label: 'Completed', value: totals?.success, tone: undefined },
    { label: 'Errors', value: totals?.errors, tone: 'text-danger' },
    { label: 'Timeouts', value: totals?.timeouts, tone: 'text-warning' },
    { label: 'Retries', value: totals?.retries, tone: 'text-warning' },
    { label: 'Slow', value: totals?.slow, tone: 'text-warning' }
  ]
  return (
    <Surface
      level='panel'
      role='region'
      aria-label='Totals since the orchestrator started'
      className='grid min-w-0 gap-3 p-3 sm:p-4'
    >
      <h3 className='text-sm font-medium text-foreground-muted'>Since the orchestrator started</h3>
      <dl className='grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5'>
        {cells.map(cell => (
          <div
            key={cell.label}
            className='grid min-w-0 gap-0.5 first:col-span-2 sm:first:col-span-1'
          >
            <dt className='text-xs text-foreground-muted'>{cell.label}</dt>
            <dd className={cn('text-xl/7 font-medium tabular-nums', cell.value ? cell.tone : 'text-foreground')}>
              {loading || cell.value === undefined ? <Skeleton className='h-7 w-12' /> : cell.value.toLocaleString()}
            </dd>
          </div>
        ))}
      </dl>
    </Surface>
  )
}
