import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

export const LiveResourceCard = ({
  label,
  value,
  detail,
  chart,
  loading
}: {
  label: string
  value: ReactNode
  detail: ReactNode
  chart: ReactNode
  loading: boolean
}) => (
  <div className='grid min-w-0 content-start gap-2 rounded-control border border-surface-border/60 p-4'>
    <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
      <span className='shrink-0 text-sm font-medium text-foreground-muted'>{label}</span>
      <span className='ml-auto min-w-0 max-w-full text-right font-mono text-lg/6 font-medium tabular-nums'>
        {loading ? <Skeleton className='h-5 w-16' /> : value}
      </span>
    </div>
    {chart}
    <span className='min-h-4 text-xs text-foreground-muted tabular-nums [overflow-wrap:anywhere]'>
      {loading ? null : detail}
    </span>
  </div>
)
