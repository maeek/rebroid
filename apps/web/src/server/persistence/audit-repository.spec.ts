import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  appendAuditEvent,
  exportAuditEvents,
  hasAuditReport,
  listAuditEvents,
  listAuditFacetValues
} from './audit-repository'
import { resetDatabaseForTests } from './database'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rebroid-audit-'))
  process.env.WEB_DATABASE_PATH = join(dir, 'web.sqlite')
})

afterEach(async () => {
  resetDatabaseForTests()
  delete process.env.WEB_DATABASE_PATH
  await rm(dir, { recursive: true, force: true })
})

it('stores who acted as an account, a scheduled task or an outside change, at the time it happened', () => {
  const occurredAt = '2026-12-01T10:00:00.000Z'
  appendAuditEvent({ actorUserId: 'ada', actorLabel: 'Ada', category: 'application', action: 'application.start' })
  appendAuditEvent({
    actorLabel: 'Morning start',
    actorKind: 'scheduled_task',
    occurredAt,
    category: 'virtual_machine',
    action: 'virtual_machine.start'
  })
  appendAuditEvent({
    actorLabel: 'Outside Rebroid',
    actorKind: 'outside',
    category: 'virtual_machine',
    action: 'virtual_machine.stop'
  })

  const kinds = Object.fromEntries(exportAuditEvents().map(event => [event.action, event.actorKind]))
  expect(kinds).toEqual({
    'application.start': 'user',
    'virtual_machine.start': 'scheduled_task',
    'virtual_machine.stop': 'outside'
  })
  expect(
    listAuditEvents({ category: 'virtual_machine' }).events.find(e => e.actorKind === 'scheduled_task')
  ).toMatchObject({ createdAt: occurredAt, actorLabel: 'Morning start', actorUserId: null })
})

it('recognizes a report it already stored', () => {
  const occurredAt = '2026-12-01T10:00:00.000Z'
  appendAuditEvent({
    actorKind: 'outside',
    occurredAt,
    category: 'virtual_machine',
    action: 'virtual_machine.stop',
    details: { reportId: 'report-1' }
  })

  expect(hasAuditReport('virtual_machine', occurredAt, 'report-1')).toBe(true)
  expect(hasAuditReport('virtual_machine', occurredAt, 'report-2')).toBe(false)
  expect(hasAuditReport('virtual_machine', '2026-12-02T10:00:00.000Z', 'report-1')).toBe(false)
})

it('offers each value that the log holds once, sorted, and leaves out what an event does not have', () => {
  expect(listAuditFacetValues()).toEqual({ actors: [], categories: [], actions: [], resourceTypes: [] })

  const event = { category: 'application', action: 'application.start' } as const
  appendAuditEvent({ ...event, actorUserId: 'zoe', actorLabel: 'Zoe', resourceType: 'device' })
  appendAuditEvent({ ...event, actorUserId: 'ada', actorLabel: 'Ada', resourceType: 'device' })
  appendAuditEvent({ actorLabel: 'Outside', category: 'auth', action: 'auth.login.success' })

  expect(listAuditFacetValues()).toEqual({
    actors: [
      { id: 'ada', label: 'Ada' },
      { id: 'zoe', label: 'Zoe' }
    ],
    categories: ['application', 'auth'],
    actions: ['application.start', 'auth.login.success'],
    resourceTypes: ['device']
  })
})
