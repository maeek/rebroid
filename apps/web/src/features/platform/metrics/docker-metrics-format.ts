import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'

export type Snapshot = DockerMetricsSnapshot
export type Operation = Snapshot['operations'][number]
export type Outcome = Snapshot['events'][number]['outcome']

export const classLabels: Record<Operation['class'], string> = { read: 'Read', mutation: 'Change', long: 'Long' }
export const outcomeLabels: Record<Outcome, string> = { error: 'Error', timeout: 'Timeout', slow: 'Slow' }
export const outcomeTones = { error: 'danger', timeout: 'warning', slow: 'neutral' } as const

const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`

export const formatDuration = (ms: number) => {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
  return `${Math.round(ms / 60_000)} min`
}

/** Plain-language problem summary for one operation, or undefined when it never misbehaved. */
export const operationProblems = (operation: Operation) => {
  const parts = [
    operation.errors && plural(operation.errors, 'error'),
    operation.timeouts && plural(operation.timeouts, 'timeout'),
    operation.retries && (operation.retries === 1 ? '1 retry' : `${operation.retries.toLocaleString()} retries`),
    operation.slow && `${operation.slow.toLocaleString()} slow`
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

export const operationCalls = (operation: Operation) => operation.success + operation.errors + operation.timeouts
