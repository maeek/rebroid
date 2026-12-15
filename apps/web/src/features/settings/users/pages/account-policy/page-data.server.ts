import { requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { getWebSettings } from '@/server/web-settings/store'
import { accountPolicyInputOf, type AccountPolicy } from '@/shared/model/settings/account-policy'

export const getAccountPolicyPageData = async () => {
  await requireAdmin()
  const [settings, groups] = await Promise.all([getWebSettings(), userService.listGroups()])
  const policy = accountPolicyInputOf(readAccountPolicy())
  const initialPolicy: AccountPolicy = {
    ...policy,
    // A group deleted since the policy was saved is no longer a default.
    defaultGroupIds: policy.defaultGroupIds.filter(id => groups.some(group => group.id === id)),
    passwordMinimumLength: settings.passwordMinimumLength,
    defaultLocale: settings.defaultLocale
  }
  return {
    initialPolicy,
    groups: groups.map(group => ({ id: group.id, name: group.name, description: group.description }))
  }
}
