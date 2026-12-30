import 'server-only'
import { auditExportLimit } from '@/shared/model/audit-export'
import { normalizePagination } from '@/shared/model/pagination'
import {
  auditActorName,
  auditEventsWithActors,
  auditOrderBy,
  auditRetentionCutoff,
  auditSelectColumns,
  auditWhere,
  normalizeAuditDetails,
  parseAuditRow
} from './audit-model'
import { getDatabase } from './database'
import type { AuditEventInput, AuditEventRow } from './audit-model'
import type { AuditEventFilters, AuditEventPage, AuditEventSort } from '@/shared/contracts/audit'

export const appendAuditEvent = (input: AuditEventInput) => {
  getDatabase()
    .prepare(
      'INSERT INTO audit_events (created_at, actor_user_id, actor_label, actor_kind, action, category, resource_type, resource_id, resource_label, outcome, details_json, source_ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      input.occurredAt ?? new Date().toISOString(),
      input.actorUserId ?? null,
      input.actorLabel?.trim() || input.actorUserId || 'system',
      input.actorKind ?? 'user',
      input.action,
      input.category,
      input.resourceType ?? null,
      input.resourceId ?? null,
      input.resourceLabel ?? null,
      input.outcome ?? 'success',
      normalizeAuditDetails(input.details),
      input.sourceIp ?? null,
      input.userAgent ?? null
    )
}

export const listAuditEvents = (
  filters: AuditEventFilters = {},
  options: { page?: number; pageSize?: number; sorting?: AuditEventSort[] } = {}
): AuditEventPage => {
  const { page: requestedPage, pageSize } = normalizePagination(options)
  const where = auditWhere(filters)
  const client = getDatabase()
  // The counts and page must describe the same snapshot if another process appends or prunes events.
  return client.transaction(() => {
    const source = filters.search?.trim() ? auditEventsWithActors : 'audit_events'
    const summary = client
      .prepare(
        `SELECT COUNT(*) FILTER (WHERE outcome = 'success') AS success,
                COUNT(*) FILTER (WHERE outcome = 'failure') AS failure, MAX(created_at) AS lastEventAt
         FROM ${source} ${where.sql}`
      )
      .get(...where.values) as AuditEventPage['summary']
    const total = summary.success + summary.failure
    const page = Math.min(requestedPage, Math.max(Math.ceil(total / pageSize), 1))
    const rows = client
      .prepare(
        `SELECT ${auditSelectColumns} FROM ${auditEventsWithActors} ${where.sql}
         ORDER BY ${auditOrderBy(options.sorting)} LIMIT ? OFFSET ?`
      )
      .all(...where.values, pageSize, (page - 1) * pageSize) as AuditEventRow[]
    return { events: rows.map(parseAuditRow), total, page, pageSize, summary }
  })()
}

export const readAuditEvent = (
  id: number,
  deviceId?: string,
  resourceType: 'device' | 'virtual_machine' = 'device'
) => {
  const deviceScope = deviceId ? ` AND resource_type = '${resourceType}' AND resource_id = ?` : ''
  const row = getDatabase()
    .prepare(`SELECT ${auditSelectColumns} FROM ${auditEventsWithActors} WHERE id = ?${deviceScope}`)
    .get(...(deviceId ? [id, deviceId] : [id])) as AuditEventRow | undefined
  return row ? parseAuditRow(row) : undefined
}

/** Steps through the index from one value to the next, instead of reading the entry of every event. */
const distinctValues = (column: 'actor_user_id' | 'category' | 'action' | 'resource_type') =>
  `WITH RECURSIVE found(value) AS (
     SELECT MIN(${column}) FROM audit_events WHERE ${column} IS NOT NULL
     UNION ALL
     SELECT (SELECT MIN(${column}) FROM audit_events WHERE ${column} > found.value)
     FROM found WHERE found.value IS NOT NULL
   ) SELECT value FROM found WHERE value IS NOT NULL`

export const listAuditFacetValues = () => {
  const client = getDatabase()
  const values = (column: 'category' | 'action' | 'resource_type') =>
    (client.prepare(distinctValues(column)).all() as Array<{ value: string }>).map(row => row.value)

  return {
    actors: client
      .prepare(
        `SELECT actor_user_id AS id, ${auditActorName} AS label FROM ${auditEventsWithActors}
         WHERE audit_events.id IN (
           SELECT (
             SELECT id FROM audit_events WHERE actor_user_id = actors.value ORDER BY created_at DESC, id DESC LIMIT 1
           ) FROM (${distinctValues('actor_user_id')}) actors
         ) ORDER BY label, actor_user_id`
      )
      .all() as Array<{ id: string; label: string }>,
    categories: values('category'),
    actions: values('action'),
    resourceTypes: values('resource_type')
  }
}

export const exportAuditEvents = (
  filters: AuditEventFilters = {},
  options: { limit?: number; sorting?: AuditEventSort[] } = {}
) => {
  const boundedLimit = Math.min(Math.max(Math.trunc(options.limit ?? auditExportLimit), 1), 10_000)
  const where = auditWhere(filters)
  const rows = getDatabase()
    .prepare(
      `SELECT ${auditSelectColumns} FROM ${auditEventsWithActors} ${where.sql}
       ORDER BY ${auditOrderBy(options.sorting)} LIMIT ?`
    )
    .all(...where.values, boundedLimit) as Parameters<typeof parseAuditRow>[0][]
  return rows.map(parseAuditRow)
}

export const purgeAuditEvents = () => getDatabase().prepare('DELETE FROM audit_events').run().changes

export const pruneAuditEventsOlderThan = (retentionDays: number) => {
  const cutoff = auditRetentionCutoff(retentionDays)
  if (!cutoff) return 0
  return getDatabase().prepare('DELETE FROM audit_events WHERE created_at < ?').run(cutoff).changes
}

/** Whether an event reported by the orchestrator with this id is already in the log, so a retried delivery adds nothing. */
export const hasAuditReport = (category: string, occurredAt: string, reportId: string) =>
  Boolean(
    getDatabase()
      .prepare(
        "SELECT 1 FROM audit_events WHERE category = ? AND created_at = ? AND json_extract(details_json, '$.reportId') = ? LIMIT 1"
      )
      .get(category, occurredAt, reportId)
  )
