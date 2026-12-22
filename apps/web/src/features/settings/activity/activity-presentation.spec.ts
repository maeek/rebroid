import { describe, expect, it } from 'vitest'
import plAudit from '@/i18n/messages/pl/audit.json'
import {
  auditActionLabel,
  auditActorLabel,
  auditMessageLookup,
  auditValueLabel,
  auditTargetLabel
} from '@/shared/model/audit-event-presentation'
import { previewAuditEvent } from './activity-preview-data'

describe('audit event presentation', () => {
  it('names operations without claiming that failed attempts completed', () => {
    expect(auditActionLabel('application.start')).toBe('Start application')
    expect(auditActionLabel('automation.trigger.update')).toBe('Update trigger')
    expect(auditActionLabel('egress_gateway.create')).toBe('Create egress gateway')
    expect(auditActionLabel('egress_gateway.delete')).toBe('Delete egress gateway')
  })

  it('keeps unknown actions readable without hiding new vocabulary', () => {
    expect(auditActionLabel('application.widget.update')).toBe('Application widget update')
    expect(auditValueLabel('future_event.type')).toBe('Future event type')
    expect(auditActionLabel('constructor')).toBe('Constructor')
  })

  it('handles absent resource metadata without hiding legitimate resource names', () => {
    expect(auditTargetLabel({ ...previewAuditEvent, resourceLabel: null, resourceType: null, resourceId: null })).toBe(
      '—'
    )
    expect(auditTargetLabel({ ...previewAuditEvent, resourceLabel: null, resourceType: 'feature_flags' })).toBe(
      'Feature flags'
    )
    expect(auditTargetLabel(previewAuditEvent)).toBe('Nightly inventory sync')
    expect(auditTargetLabel({ ...previewAuditEvent, resourceLabel: 'none' })).toBe('none')
    expect(auditTargetLabel({ ...previewAuditEvent, resourceLabel: null, resourceType: null })).toBe(
      previewAuditEvent.resourceId
    )
  })

  it('uses the actor name with safe fallbacks', () => {
    expect(auditActorLabel(previewAuditEvent)).toBe('Alex Morgan')
    expect(auditActorLabel({ ...previewAuditEvent, actorLabel: '', actorUserId: null })).toBe('System')
  })

  it('names scheduled tasks and changes outside Rebroid in the active language', () => {
    const task = {
      ...previewAuditEvent,
      actorKind: 'scheduled_task',
      actorLabel: 'Morning start',
      actorUserId: null
    } as const
    const outside = {
      ...previewAuditEvent,
      actorKind: 'outside',
      actorLabel: 'Outside Rebroid',
      actorUserId: null
    } as const
    const polish = auditMessageLookup(plAudit)

    expect(auditActorLabel(task)).toBe('Scheduled task: Morning start')
    expect(auditActorLabel(outside)).toBe('Outside Rebroid')
    expect(auditActorLabel(task, polish)).toBe('Zaplanowane zadanie: Morning start')
    expect(auditActorLabel(outside, polish)).toBe('Poza Rebroid')
    expect(auditActionLabel('virtual_machine.force_off')).toBe('Force off virtual machine')
    expect(auditActionLabel('virtual_machine.start', polish)).toBe('Uruchomienie maszyny wirtualnej')
    expect(auditActionLabel('virtual_machine.console_opened')).toBe('Open virtual machine console')
    expect(auditValueLabel('virtual_machine', polish)).toBe('Maszyna wirtualna')
  })

  it('names webhook, network, storage and display session changes in both languages', () => {
    const polish = auditMessageLookup(plAudit)
    expect(auditActionLabel('webhook.disable')).toBe('Disable webhook')
    expect(auditActionLabel('webhook.disable', polish)).toBe('Wyłączenie webhooka')
    expect(auditActionLabel('virtual_machine.network.stop')).toBe('Stop virtual machine network')
    expect(auditActionLabel('virtual_machine.pool.activate', polish)).toBe('Aktywacja puli pamięci')
    expect(auditActionLabel('virtual_machine.volume.uploaded')).toBe('Upload storage volume')
    expect(auditActionLabel('application.viewer.end_session')).toBe('End display session')
    expect(auditValueLabel('storage_volume', polish)).toBe('Wolumin pamięci')
  })

  it('uses the translation for known codes and the generated English label for the rest', () => {
    const polish = auditMessageLookup(plAudit)
    expect(auditActionLabel('auth.login.success', polish)).toBe('Logowanie')
    expect(auditActionLabel('application.start', polish)).toBe('Uruchomienie aplikacji')
    expect(auditActionLabel('application.widget.update', polish)).toBe('Application widget update')
    expect(auditActionLabel('auth.login', polish)).toBe('Auth login')
    expect(auditValueLabel('failure', polish)).toBe('Niepowodzenie')
    expect(auditTargetLabel({ ...previewAuditEvent, resourceLabel: null, resourceType: 'feature_flags' }, polish)).toBe(
      'Funkcje platformy'
    )
    expect(auditActorLabel({ ...previewAuditEvent, actorLabel: '', actorUserId: null }, polish)).toBe('System')
  })
})
