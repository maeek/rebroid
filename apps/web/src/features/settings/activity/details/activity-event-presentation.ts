import { formatBytes } from '@/lib/format-bytes'
import { auditActorLabel, auditTargetLabel } from '@/shared/model/audit-event-presentation'
import type { AuditEvent } from '@/shared/contracts/audit'

const pastTense: Record<string, string> = {
  clone: 'cloned',
  create: 'created',
  delete: 'deleted',
  purge: 'purged',
  remove: 'removed',
  reset: 'reset',
  revoke: 'revoked',
  run: 'ran',
  start: 'started',
  stop: 'stopped',
  update: 'updated'
}

/** One plain sentence for the event, such as "admin started abc", when its action ends in a known verb. */
export const activityEventSummary = (event: AuditEvent) => {
  const verb = event.action.split('.').pop() ?? ''
  if (!Object.hasOwn(pastTense, verb)) return null
  const actor = auditActorLabel(event)
  const target = auditTargetLabel(event)
  const object = target === '—' ? '' : ` ${target}`
  return event.outcome === 'failure' ? `${actor} could not ${verb}${object}` : `${actor} ${pastTense[verb]}${object}`
}

const formatDuration = (ms: number) => {
  const units: [number, string][] = [
    [3_600_000, 'h'],
    [60_000, 'min'],
    [1000, 's']
  ]
  for (const [size, unit] of units) {
    if (Math.abs(ms) >= size) return `${Number((ms / size).toFixed(1))} ${unit}`
  }
  return `${ms} ms`
}

export type ActivityEventDataField = { key: string; value: string; hint?: string }

const hintFor = (key: string, value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  if (/Ms$/.test(key)) return formatDuration(value)
  if (/(Seconds|Secs)$/.test(key)) return formatDuration(value * 1000)
  if (/Bytes$/i.test(key) && value >= 0) return formatBytes(value)
  return undefined
}

/** The event's recorded data as top-level fields; nested values stay compact JSON. */
export const activityEventDataFields = (details: Record<string, unknown>): ActivityEventDataField[] =>
  Object.entries(details).map(([key, value]) => {
    const hint = hintFor(key, value)
    return {
      key,
      value: typeof value === 'string' ? value : (JSON.stringify(value) ?? 'null'),
      ...(hint ? { hint } : {})
    }
  })
