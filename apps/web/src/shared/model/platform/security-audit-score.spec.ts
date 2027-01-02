import { describe, expect, it } from 'vitest'
import { worstSecurityAuditChecks } from './security-audit-score'

describe('worstSecurityAuditChecks', () => {
  it('counts a check of several servers once, by its worst result', () => {
    const merged = worstSecurityAuditChecks({
      checks: [
        { id: 'cgroup_version', status: 'in_place', observed: '2' },
        { id: 'user_namespaces', status: 'review', observed: null }
      ],
      hosts: [
        { id: 'a', name: 'a', checks: [{ id: 'cgroup_version', status: 'attention', observed: '1' }] },
        { id: 'b', name: 'b', checks: [{ id: 'user_namespaces', status: 'in_place', observed: 'userns' }] },
        { id: 'c', name: 'c', checks: null }
      ]
    })
    expect(merged.map(({ id, status }) => [id, status])).toEqual([
      ['cgroup_version', 'attention'],
      ['user_namespaces', 'review']
    ])
  })
})
