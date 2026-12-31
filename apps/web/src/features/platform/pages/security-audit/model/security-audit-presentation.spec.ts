import { describe, expect, it } from 'vitest'
import messages from '@/i18n/messages/en/platformSecurityAudit.json'
import { securityAuditResultKey } from './security-audit-presentation'

const lookup = (key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages)

describe('security audit presentation', () => {
  it('uses a generic message for a status a check is not known to report', () => {
    expect(securityAuditResultKey({ id: 'kernel_updates', status: 'in_place', observed: null })).toBe(
      'fallback.in_place'
    )
    expect(lookup('fallback.in_place')).toEqual(expect.any(String))
  })
})
