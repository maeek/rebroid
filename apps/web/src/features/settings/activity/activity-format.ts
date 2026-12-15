import { auditActionLabel, auditValueLabel, type AuditMessages } from '@/shared/model/audit-event-presentation'
import type { ActivityFacets, ActivityFilterEntry } from './activity-types'
import type { AuditEvent, AuditFilterValues } from '@/shared/contracts/audit'

export const allActivityFilterValue = '__all__'

export const dateInputValue = (value: string | undefined) => {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
}

export const compactActivityParams = (values: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    const text = String(value ?? '').trim()
    if (text) params.set(key, text)
  }
  return params
}

/** The translated name of each filter, and the audit labels for its value. */
export type ActivityFilterText = { names: Record<keyof AuditFilterValues, string>; audit: AuditMessages }

export const activityFilterEntries = (
  filters: AuditFilterValues,
  facets: ActivityFacets,
  { names, audit }: ActivityFilterText
): ActivityFilterEntry[] => {
  const entries: ActivityFilterEntry[] = []
  const add = (key: keyof AuditFilterValues, value: string | undefined) => {
    if (value) entries.push({ key, label: names[key], value })
  }

  add('search', filters.search)
  add(
    'actor',
    filters.actor ? (facets.actors.find(actor => actor.id === filters.actor)?.label ?? filters.actor) : undefined
  )
  add('category', filters.category ? auditValueLabel(filters.category, audit) : undefined)
  add('action', filters.action ? auditActionLabel(filters.action, audit) : undefined)
  add('resourceType', filters.resourceType ? auditValueLabel(filters.resourceType, audit) : undefined)
  add('resourceId', filters.resourceId)
  add('outcome', filters.outcome ? auditValueLabel(filters.outcome, audit) : undefined)
  add('from', dateInputValue(filters.from))
  add('to', dateInputValue(filters.to))

  return entries
}

export const outcomeTone = (outcome: AuditEvent['outcome']) => (outcome === 'failure' ? 'danger' : 'neutral')
