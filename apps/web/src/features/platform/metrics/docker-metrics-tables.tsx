import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Visible } from '@/components/ui/visible'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import {
  metricsDurationOptions,
  operationCalls,
  operationProblems,
  outcomeTones,
  type Snapshot
} from './docker-metrics-format'
import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'

export function OperationsTable({ data, loading }: { data: Snapshot | null; loading: boolean }) {
  const t = useTranslations('platformMetrics')
  const formatters = useFormatters()
  const operations = [...(data?.operations ?? [])].sort((a, b) => operationCalls(b) - operationCalls(a))
  return (
    <Section
      surface='panel'
      title={t('operations.title')}
      description={t('operations.description')}
      headingSpacing='default'
      contentClassName='gap-4'
    >
      {!loading && operations.length === 0 ? (
        <p className='text-sm text-foreground-muted'>{t('operations.empty')}</p>
      ) : (
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader className='bg-surface-band/55'>
              <TableRow className='hover:bg-transparent'>
                <TableHead>{t('columns.operation')}</TableHead>
                <TableHead className='text-right'>{t('columns.calls')}</TableHead>
                <TableHead className='text-right'>{t('columns.average')}</TableHead>
                <TableHead className='text-right'>{t('columns.max')}</TableHead>
                <TableHead>{t('columns.problems')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <MetricsTableSkeleton columns={5} />
              ) : (
                operations.map(operation => {
                  const problems = operationProblems(operation, t)
                  return (
                    <TableRow key={`${operation.class}:${operation.operation}`}>
                      <TableCell>
                        <span className='font-mono text-sm'>{operation.operation}</span>
                        <span className='ms-2 text-xs text-foreground-muted'>{t(`class.${operation.class}`)}</span>
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatters.number(operationCalls(operation))}
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatters.duration(operation.averageDurationMs, metricsDurationOptions)}
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatters.duration(operation.maxDurationMs, metricsDurationOptions)}
                      </TableCell>
                      <TableCell className={cn('min-w-40', problems ? 'text-warning' : 'text-foreground-muted')}>
                        {problems ?? t('operations.noProblems')}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </Section>
  )
}

export const RecentDockerOperations = ({ data, loading }: { data: DockerMetricsSnapshot | null; loading: boolean }) => {
  const t = useTranslations('platformMetrics')
  const formatters = useFormatters()
  return (
    <Section
      surface='panel'
      title={t('recent.title')}
      description={t('recent.description')}
      headingSpacing='default'
      contentClassName='gap-4'
    >
      <Visible when={!loading && data?.events.length === 0}>
        <p className='text-sm text-foreground-muted'>{t('recent.empty')}</p>
      </Visible>
      <Visible when={loading || (data?.events.length ?? 0) > 0}>
        <div className='max-h-96 overflow-auto'>
          <Table>
            <TableHeader className='bg-surface-band/55'>
              <TableRow className='hover:bg-transparent'>
                <TableHead>{t('columns.time')}</TableHead>
                <TableHead>{t('columns.operation')}</TableHead>
                <TableHead>{t('columns.outcome')}</TableHead>
                <TableHead className='text-right'>{t('columns.duration')}</TableHead>
                <TableHead>{t('columns.error')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <MetricsTableSkeleton columns={5} />
              ) : (
                [...(data?.events ?? [])].reverse().map((event, index) => (
                  <TableRow key={`${event.timestamp}:${event.operation}:${index}`}>
                    <TableCell className='whitespace-nowrap tabular-nums'>
                      <DateTimeValue
                        value={event.timestamp}
                        compact
                        showSeconds
                      />
                    </TableCell>
                    <TableCell>
                      <span className='font-mono text-sm'>{event.operation}</span>
                      <span className='ms-2 text-xs text-foreground-muted'>{t(`class.${event.class}`)}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={outcomeTones[event.outcome]}>{t(`outcome.${event.outcome}`)}</Badge>
                    </TableCell>
                    <TableCell className='text-right whitespace-nowrap tabular-nums'>
                      {formatters.duration(event.durationMs, metricsDurationOptions)}
                    </TableCell>
                    <TableCell className='min-w-48 [overflow-wrap:anywhere]'>{event.error ?? '—'}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Visible>
    </Section>
  )
}

const MetricsTableSkeleton = ({ columns }: { columns: number }) => (
  <>
    {Array.from({ length: 4 }, (_, row) => (
      <TableRow key={row}>
        {Array.from({ length: columns }, (_cell, column) => (
          <TableCell key={column}>
            <Skeleton className='h-4 w-20 max-w-full' />
          </TableCell>
        ))}
      </TableRow>
    ))}
  </>
)
