import { describe, expect, it } from 'vitest'
import messages from '@/i18n/messages/en/platformSecurityAudit.json'
import {
  countSecurityAuditStatuses,
  groupSecurityAuditChecks,
  securityAuditCheckStatuses,
  securityAuditGroups,
  securityAuditRisk,
  securityAuditResultKey
} from './security-audit-presentation'
import type { SecurityAuditCheck, SecurityAuditCheckId } from '@/shared/contracts/security-audit'

const lookup = (key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages)

const checkIds = Object.keys(securityAuditCheckStatuses) as SecurityAuditCheckId[]

describe('security audit presentation', () => {
  it('places every check in exactly one group', () => {
    const grouped = securityAuditGroups.flatMap(group => group.checks)
    expect([...grouped].sort()).toEqual([...checkIds].sort())
  })

  it('has a title, a change and a result message for every status a check reports', () => {
    for (const id of checkIds) {
      expect(lookup(`checks.${id}.title`)).toEqual(expect.any(String))
      expect(lookup(`checks.${id}.change`)).toEqual(expect.any(String))
      for (const status of securityAuditCheckStatuses[id]) {
        expect(lookup(securityAuditResultKey({ id, status, observed: null }))).toEqual(expect.any(String))
      }
    }
  })

  it('describes the container profile by the profile in use', () => {
    for (const profile of ['privileged', 'restricted', 'hardened', 'unprivileged']) {
      const key = securityAuditResultKey({ id: 'container_profile', status: 'review', observed: profile })
      expect(key).toBe(`checks.container_profile.profiles.${profile}`)
      expect(lookup(key)).toEqual(expect.any(String))
    }
  })

  it('uses a generic message for a status a check is not known to report', () => {
    expect(securityAuditResultKey({ id: 'kernel_updates', status: 'in_place', observed: null })).toBe(
      'fallback.in_place'
    )
    expect(lookup('fallback.in_place')).toEqual(expect.any(String))
  })

  it('never describes the deployment as secure or safe, except to say a result does not mean that', () => {
    const flatten = (node: unknown, prefix: string): [string, string][] =>
      typeof node === 'string'
        ? [[prefix, node]]
        : Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
            flatten(value, prefix ? `${prefix}.${key}` : key)
          )
    const claims = flatten(messages, '').filter(([, text]) => /\bsecure\b|\bsafe\b/i.test(text))
    expect(claims.map(([key]) => key)).toEqual(['scope.description'])
    expect(claims[0]?.[1]).toMatch(/does not guarantee a secure deployment/)
  })

  it('groups checks most urgent first and counts statuses', () => {
    const checks: SecurityAuditCheck[] = [
      { id: 'host_gpu', status: 'in_place', observed: 'software' },
      { id: 'container_profile', status: 'attention', observed: 'privileged' },
      { id: 'kernel_updates', status: 'review', observed: '6.8.0' }
    ]
    const groups = groupSecurityAuditChecks(checks)
    expect(groups.find(group => group.id === 'android')?.checks.map(check => check.id)).toEqual([
      'container_profile',
      'host_gpu'
    ])
    expect(groups.find(group => group.id === 'engine')?.checks).toEqual([])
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
