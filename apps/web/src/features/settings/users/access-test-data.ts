import { defaultUserQuota } from '@/shared/permissions/permissions'
import type { UserGroup } from '@/shared/contracts/auth-user'

const testGroup = (id: string, name: string, permissions: UserGroup['permissions']): UserGroup => ({
  id,
  name,
  description: '',
  permissions,
  quotas: defaultUserQuota,
  createdAt: '',
  updatedAt: ''
})

export const operators = testGroup('operators', 'Operators', { 'applications:create': true })
export const auditors = testGroup('auditors', 'Auditors', { 'applications:create': false })
export const administrators = testGroup('admins', 'Administrators', {})
