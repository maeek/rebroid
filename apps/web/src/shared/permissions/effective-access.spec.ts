import { describe, expect, it } from 'vitest'
import { resolveEffectiveAccess } from './effective-access'
import { defaultUserQuota, normalizeGroupQuota } from './permissions'
import type { UserGroup } from '@/shared/contracts/auth-user'

const groups: UserGroup[] = [
  {
    id: 'operators',
    name: 'Operators',
    description: 'Runtime operators',
    permissions: {
      'applications:start': true,
      'applications:create': true
    },
    quotas: {
      maxOpenApps: 2,
      maxSessionSeconds: 3600,
      maxMemoryMb: 2048,
      maxCpuCpus: 2
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'auditors',
    name: 'Auditors',
    description: 'Audit viewers',
    permissions: {
      'applications:view-logs': true,
      'applications:start': true
    },
    quotas: {
      maxOpenApps: 2,
      maxSessionSeconds: 3600,
      maxMemoryMb: 2048,
      maxCpuCpus: 2
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
]

describe('effective access', () => {
  it('uses the final resolved group’s entire quota profile, including unlimited fields', () => {
    const operators = { ...groups[0], quotas: normalizeGroupQuota({ maxMemoryMb: 4096, maxCpuCpus: 4 }) }
    const auditors = { ...groups[1], quotas: normalizeGroupQuota({ maxOpenApps: null }) }
    expect(resolveEffectiveAccess([operators, auditors], ['operators', 'auditors', 'missing']).quotas).toEqual({
      ...defaultUserQuota,
      maxOpenApps: null
    })
    expect(resolveEffectiveAccess([operators, auditors], ['auditors', 'operators']).quotas).toEqual(operators.quotas)
  })
})
