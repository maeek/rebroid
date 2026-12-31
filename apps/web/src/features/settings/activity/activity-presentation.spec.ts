import { describe, expect, it } from 'vitest'
import plAudit from '@/i18n/messages/pl/audit.json'
import { auditActionLabel, auditMessageLookup, auditValueLabel } from '@/shared/model/audit-event-presentation'

describe('audit event presentation', () => {
  it('names webhook, network, storage and display session changes in both languages', () => {
    const polish = auditMessageLookup(plAudit)
    expect(auditActionLabel('webhook.disable')).toBe('Disable webhook')
    expect(auditActionLabel('webhook.disable', polish)).toBe('Wyłączenie webhooka')
    expect(auditActionLabel('virtual_machine.network.stop')).toBe('Stop virtual machine network')
    expect(auditActionLabel('virtual_machine.pool.activate', polish)).toBe('Uruchomienie magazynu')
    expect(auditActionLabel('virtual_machine.volume.uploaded')).toBe('Upload storage volume')
    expect(auditActionLabel('application.viewer.end_session')).toBe('End display session')
    expect(auditValueLabel('storage_volume', polish)).toBe('Wolumin pamięci')
  })
})
