import type { FormatDurationOptions } from '@/lib/format-duration'
import type { DockerMetricsSnapshot } from '@/shared/contracts/diagnostics'
import type { useTranslations } from 'next-intl'

export type Snapshot = DockerMetricsSnapshot
export type Operation = Snapshot['operations'][number]
export type Outcome = Snapshot['events'][number]['outcome']
export type MetricsTranslator = ReturnType<typeof useTranslations<'platformMetrics'>>

export const outcomeTones = { error: 'danger', timeout: 'warning', slow: 'neutral' } as const

/** Duration display for Docker call timings: whole seconds from 10 s, minutes from 1 min. */
export const metricsDurationOptions = {
  wholeSecondsFrom: 10_000,
  minutesFrom: 60_000
} as const satisfies Omit<FormatDurationOptions, 'locale'>

/** Plain-language problem summary for one operation, or undefined when it never misbehaved. */
export const operationProblems = (operation: Operation, t: MetricsTranslator) => {
  const parts = [
    operation.errors && t('problems.errors', { count: operation.errors }),
    operation.timeouts && t('problems.timeouts', { count: operation.timeouts }),
    operation.retries && t('problems.retries', { count: operation.retries }),
    operation.slow && t('problems.slow', { count: operation.slow })
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

export const operationCalls = (operation: Operation) => operation.success + operation.errors + operation.timeouts
