import { describe, expect, it } from 'vitest'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { countGroupChanges, toGroupDraft } from './group-edit-page-model'
import type { UserGroup } from '@/shared/contracts/auth-user'

const group: UserGroup = {
  id: 'operators',
  name: 'Operators',
  description: '',
  permissions: { 'applications:start': true, 'applications:stop': true },
  quotas: defaultUserQuota,
  createdAt: '',
  updatedAt: ''
}

describe('countGroupChanges', () => {
  it('counts each permission, and every other field once', () => {
    const draft = toGroupDraft(group)
    expect(countGroupChanges(draft, group)).toBe(0)
    expect(
      countGroupChanges(
        {
          ...draft,
          name: 'Support',
          quotas: { ...draft.quotas, maxOpenApps: 9, maxCpuCpus: 1 },
          permissions: { 'applications:start': false, 'applications:delete': true }
        },
        group
      )
    ).toBe(5)
  })
})
