export type AuditEventOutcome = 'success' | 'failure'

/**
 * Who acted. A `user` event has an account, or none for the system; for a `scheduled_task` the label is the task's
 * name; an `outside` event is a change made on a host outside Rebroid.
 */
export type AuditActorKind = 'user' | 'scheduled_task' | 'outside'

export interface AuditEvent {
  id: number
  actorUserId: string | null
  actorUsername?: string | null
  actorLabel: string
  actorKind: AuditActorKind
  action: string
  category: string
  resourceType: string | null
  resourceId: string | null
  resourceLabel: string | null
  outcome: AuditEventOutcome
  details: Record<string, unknown>
  sourceIp: string | null
  userAgent: string | null
  createdAt: string
}

export type AuditFilterValues = {
  search?: string
  actor?: string
  category?: string
  action?: string
  resourceType?: string
  resourceId?: string
  outcome?: AuditEventOutcome
  from?: string
  to?: string
}

export interface AuditEventFilters {
  search?: string
  actorUserId?: string
  category?: string
  action?: string
  resourceType?: string
  resourceId?: string
  outcome?: AuditEventOutcome
  from?: string
  to?: string
}

export interface AuditEventPage {
  events: AuditEvent[]
  total: number
  page: number
  pageSize: number
  summary: {
    success: number
    failure: number
    lastEventAt: string | null
  }
}

export type AuditEventSortField = 'createdAt' | 'actorLabel' | 'action' | 'category' | 'outcome' | 'resourceLabel'

export interface AuditEventSort {
  id: AuditEventSortField
  desc: boolean
}

export type AuditSearchParams = Record<string, string | string[] | undefined>

export type AuditSearchHit = { id: number; title: string; detail: string }
