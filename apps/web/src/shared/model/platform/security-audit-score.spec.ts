import { describe, expect, it } from 'vitest'
import { countSecurityAuditStatuses, securityAuditRisk } from './security-audit-score'
import type { SecurityAuditCheck } from '@/shared/contracts/security-audit'

describe('security audit score', () => {
  it('counts the checks of each status', () => {
    const checks: SecurityAuditCheck[] = [
      { id: 'host_gpu', status: 'in_place', observed: 'software' },
      { id: 'container_profile', status: 'attention', observed: 'privileged' },
      { id: 'kernel_updates', status: 'review', observed: '6.8.0' }
    ]
    expect(countSecurityAuditStatuses(checks)).toEqual({ attention: 1, review: 1, unknown: 0, in_place: 1 })
  })

  it('scores risk from the results, each problem adding less than the one before', () => {
    const make = (...statuses: SecurityAuditCheck['status'][]): SecurityAuditCheck[] =>
      statuses.map(status => ({ id: 'kernel_updates', status, observed: null }))
    expect(securityAuditRisk(make('in_place', 'in_place'))).toEqual({ score: 0, level: 'low' })
    expect(securityAuditRisk(make('review', 'in_place'))).toEqual({ score: 5, level: 'low' })
    expect(securityAuditRisk(make('attention', 'in_place'))).toEqual({ score: 25, level: 'moderate' })
    expect(securityAuditRisk(make('attention', 'attention')).score).toBe(44)
    expect(securityAuditRisk(make('attention', 'attention', 'attention')).level).toBe('elevated')
    expect(securityAuditRisk(make('attention', 'attention', 'attention', 'attention', 'attention')).level).toBe('high')
  })
})
