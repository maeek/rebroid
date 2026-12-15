import { auditActorLabel, auditTargetLabel, type AuditMessages } from '@/shared/model/audit-event-presentation'
import type { Formatters } from '@/lib/formatters'
import type { AuditEvent } from '@/shared/contracts/audit'

const summaryVerbs = new Set([
  'clone',
  'create',
  'delete',
  'purge',
  'remove',
  'reset',
  'revoke',
  'run',
  'start',
  'stop',
  'update'
])

type SummaryValues = { actor: string; verb: string; target: string; withTarget: 'yes' | 'no' }

export type ActivitySummaryText = {
  t: (key: 'detail.succeeded' | 'detail.failed', values: SummaryValues) => string
  audit: AuditMessages
}

/** One plain sentence for the event, such as "admin started abc", when its action ends in a known verb. */
export const activityEventSummary = (event: AuditEvent, { t, audit }: ActivitySummaryText) => {
  const verb = event.action.split('.').pop() ?? ''
  if (!summaryVerbs.has(verb)) return null
  const target = auditTargetLabel(event, audit)
  const values: SummaryValues = {
    actor: auditActorLabel(event, audit),
    verb,
    target,
    withTarget: target === '—' ? 'no' : 'yes'
  }
  return t(event.outcome === 'failure' ? 'detail.failed' : 'detail.succeeded', values)
}

const durationUnits: [number, string][] = [
  [3_600_000, 'h'],
  [60_000, 'min'],
  [1000, 's']
]

const formatDuration = (ms: number, formatters: Pick<Formatters, 'number'>) => {
  for (const [size, unit] of durationUnits) {
    if (Math.abs(ms) >= size) return `${formatters.number(Number((ms / size).toFixed(1)))} ${unit}`
  }
  return `${formatters.number(ms)} ms`
}

export type ActivityEventDataField = { key: string; value: string; hint?: string }

const hintFor = (key: string, value: unknown, formatters: Pick<Formatters, 'number' | 'bytes'>) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  if (/Ms$/.test(key)) return formatDuration(value, formatters)
  if (/(Seconds|Secs)$/.test(key)) return formatDuration(value * 1000, formatters)
  if (/Bytes$/i.test(key) && value >= 0) return formatters.bytes(value)
  return undefined
}

/** The event's recorded data as top-level fields; nested values stay compact JSON. */
export const activityEventDataFields = (
  details: Record<string, unknown>,
  formatters: Pick<Formatters, 'number' | 'bytes'>
): ActivityEventDataField[] =>
  Object.entries(details).map(([key, value]) => {
    const hint = hintFor(key, value, formatters)
    return {
      key,
      value: typeof value === 'string' ? value : (JSON.stringify(value) ?? 'null'),
      ...(hint ? { hint } : {})
    }
  })
