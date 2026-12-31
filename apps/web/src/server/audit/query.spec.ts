import { describe, expect, it } from 'vitest'
import { auditFiltersFromSearchParams, auditEventsToCsv } from './query'
import type { AuditEvent } from '@/shared/contracts/audit'

describe('audit URL and CSV normalization', () => {
  it('retains inclusive UTC date boundaries and precise timestamps', () => {
    expect(auditFiltersFromSearchParams({ from: '2024-02-29', to: '2024-02-29' })).toMatchObject({
      from: '2024-02-29T00:00:00.000Z',
      to: '2024-02-29T23:59:59.999Z'
    })
    expect(auditFiltersFromSearchParams({ from: '2026-11-08T12:30:00+02:00' }).from).toBe('2026-11-08T10:30:00.000Z')
  })

  it.each(['=formula()', '+formula()', '-formula()', '@formula()', '\tformula()', '\rformula()'])(
    'escapes spreadsheet formula prefixes: %s',
    actorLabel => {
      const event: AuditEvent = {
        id: 1,
        createdAt: '2026-11-08T00:00:00Z',
        actorLabel,
        actorKind: 'user',
        actorUserId: null,
        category: 'auth',
        action: 'auth.login.success',
        outcome: 'success',
        resourceId: null,
        resourceType: null,
        resourceLabel: null,
        sourceIp: null,
        userAgent: null,
        details: { message: 'quote " and\nnewline' }
      }
      const csv = auditEventsToCsv([event])
      expect(csv).toContain(`"'${actorLabel.replaceAll('"', '""')}"`)
      expect(csv).toContain('auth.login.success')
      expect(csv).not.toContain('"null"')
    }
  )

  it('exports the actor kind and a readable label for scheduled tasks and outside changes', () => {
    const base: AuditEvent = {
      id: 1,
      createdAt: '2026-11-08T00:00:00Z',
      actorLabel: 'Morning start',
      actorKind: 'scheduled_task',
      actorUserId: null,
      category: 'virtual_machine',
      action: 'virtual_machine.start',
      outcome: 'success',
      resourceId: 'uuid',
      resourceType: 'virtual_machine',
      resourceLabel: 'db',
      sourceIp: null,
      userAgent: null,
      details: {}
    }
    const rows = auditEventsToCsv([
      base,
      { ...base, id: 2, actorKind: 'outside', actorLabel: 'Outside Rebroid' },
      { ...base, id: 3, actorKind: 'user', actorLabel: 'Ada', actorUserId: 'ada' }
    ]).split('\n')

    expect(rows[0]).toContain('"actor_label","actor_kind","category"')
    expect(rows[1]).toContain('"Scheduled task: Morning start","scheduled_task"')
    expect(rows[2]).toContain('"Outside Rebroid","outside"')
    expect(rows[3]).toContain('"Ada","user"')
  })
})
