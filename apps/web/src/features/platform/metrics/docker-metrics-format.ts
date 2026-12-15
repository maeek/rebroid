import { formatDuration as formatMilliseconds } from '@/lib/format-duration'
import { countLabel } from '@/lib/plural'
import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'

export type Snapshot = DockerMetricsSnapshot
export type Operation = Snapshot['operations'][number]
export type Outcome = Snapshot['events'][number]['outcome']

export const classLabels: Record<Operation['class'], string> = { read: 'Read', mutation: 'Change', long: 'Long' }
export const outcomeLabels: Record<Outcome, string> = { error: 'Error', timeout: 'Timeout', slow: 'Slow' }
export const outcomeTones = { error: 'danger', timeout: 'warning', slow: 'neutral' } as const

export const formatDuration = (ms: number) => formatMilliseconds(ms, { wholeSecondsFrom: 10_000, minutesFrom: 60_000 })

/** Plain-language problem summary for one operation, or undefined when it never misbehaved. */
export const operationProblems = (operation: Operation) => {
  const parts = [
    operation.errors && countLabel(operation.errors, 'error', undefined, { locale: 'en' }),
    operation.timeouts && countLabel(operation.timeouts, 'timeout', undefined, { locale: 'en' }),
    operation.retries && countLabel(operation.retries, 'retry', 'retries', { locale: 'en' }),
    operation.slow && `${operation.slow.toLocaleString()} slow`
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

export const operationCalls = (operation: Operation) => operation.success + operation.errors + operation.timeouts
