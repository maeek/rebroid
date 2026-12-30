import { requireAdmin } from '@/server/auth/authorization'
import { readUsersFile } from '@/server/auth/user-store'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { getWebSettings } from '@/server/web-settings/store'
import type { UserListEntry } from '@/shared/contracts/auth-user'
import type { NewUserPolicy } from '@/shared/model/settings/account-policy'

export const getUsersListPageData = async () => {
  const admin = await requireAdmin()
  const [directory, { passwordMinimumLength, defaultLocale }] = await Promise.all([readUsersFile(), getWebSettings()])
  const groups = directory.groups.map(({ id, name, description }) => ({ id, name, description }))
  const knownGroups = new Set(groups.map(group => group.id))
  const users = directory.users.map((user): UserListEntry => ({
    id: user.id,
    username: user.username,
    name: user.name,
    avatarDataUrl: user.avatarDataUrl,
    groupIds: user.groupIds.filter(id => knownGroups.has(id)),
    disabled: user.disabled,
    passwordChangeRequired: user.passwordChangeRequired,
    mfaEnabled: Boolean(user.mfaSecretEncrypted)
  }))
  const policy = readAccountPolicy()
  const newUserPolicy: NewUserPolicy = {
    passwordMinimumLength,
    defaultGroupIds: policy.defaultGroupIds.filter(id => knownGroups.has(id)),
    passwordChangeRequired: policy.newUsersChangePassword,
    defaultLocale
  }
  return { users, groups, newUserPolicy, currentUserId: admin.id }
}
