import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusBadge } from '@/components/ui/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Visible } from '@/components/ui/visible'
import { cn } from '@/lib/utils'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import {
  classLabels,
  formatDuration,
  operationCalls,
  operationProblems,
  outcomeLabels,
  outcomeTones,
  type Snapshot
} from './docker-metrics-format'
import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'

export function OperationsTable({ data, loading }: { data: Snapshot | null; loading: boolean }) {
  const operations = [...(data?.operations ?? [])].sort((a, b) => operationCalls(b) - operationCalls(a))
  return (
    <Section
      surface='panel'
      title='Operations'
      description='Every Docker call the orchestrator made, busiest first.'
      headingSpacing='default'
      contentClassName='gap-4'
    >
      {!loading && operations.length === 0 ? (
        <p className='text-sm text-foreground-muted'>No Docker operations recorded yet.</p>
      ) : (
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader className='bg-surface-band/55'>
              <TableRow className='hover:bg-transparent'>
                <TableHead>Operation</TableHead>
                <TableHead className='text-right'>Calls</TableHead>
                <TableHead className='text-right'>Average</TableHead>
                <TableHead className='text-right'>Max</TableHead>
                <TableHead>Problems</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <MetricsTableSkeleton columns={5} />
              ) : (
                operations.map(operation => {
                  const problems = operationProblems(operation)
                  return (
                    <TableRow key={`${operation.class}:${operation.operation}`}>
                      <TableCell>
                        <span className='font-mono text-sm'>{operation.operation}</span>
                        <span className='ms-2 text-xs text-foreground-muted'>{classLabels[operation.class]}</span>
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {operationCalls(operation).toLocaleString()}
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatDuration(operation.averageDurationMs)}
                      </TableCell>
                      <TableCell className='text-right whitespace-nowrap tabular-nums'>
                        {formatDuration(operation.maxDurationMs)}
                      </TableCell>
                      <TableCell className={cn('min-w-40', problems ? 'text-warning' : 'text-foreground-muted')}>
                        {problems ?? 'None'}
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

export const RecentDockerOperations = ({ data, loading }: { data: DockerMetricsSnapshot | null; loading: boolean }) => (
  <Section
    surface='panel'
    title='Recent problems'
    description='Failed, timed-out and slow Docker calls, newest first.'
    headingSpacing='default'
    contentClassName='gap-4'
  >
    <Visible when={!loading && data?.events.length === 0}>
      <p className='text-sm text-foreground-muted'>No slow or failed Docker operations recorded.</p>
    </Visible>
    <Visible when={loading || (data?.events.length ?? 0) > 0}>
      <div className='max-h-96 overflow-auto'>
        <Table>
          <TableHeader className='bg-surface-band/55'>
            <TableRow className='hover:bg-transparent'>
              <TableHead>Time</TableHead>
              <TableHead>Operation</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead className='text-right'>Duration</TableHead>
              <TableHead>Error</TableHead>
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
                    <span className='ms-2 text-xs text-foreground-muted'>{classLabels[event.class]}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={outcomeTones[event.outcome]}>{outcomeLabels[event.outcome]}</StatusBadge>
                  </TableCell>
                  <TableCell className='text-right whitespace-nowrap tabular-nums'>
                    {formatDuration(event.durationMs)}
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
