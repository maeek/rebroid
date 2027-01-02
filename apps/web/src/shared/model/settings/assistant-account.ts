import { hasPermission, type PermissionId, type PermissionMap } from '@/shared/permissions/permissions'
import { fullAssistantAccess, type AssistantAccess } from './assistant-access'
import { assistantRule, assistantRuleIds, type AssistantRuleId, type AssistantRules } from './assistant-rules'

/** What decides, besides the limits, what the assistants of an account can do. */
export type AssistantAccount = { isPlatformAdmin: boolean; permissions: PermissionMap }

/** What the account lacks: to be an administrator, each of the permissions, or one of them. */
export type MissingAccess =
  { state: 'administrator' } | { state: 'permissions'; permissions: readonly PermissionId[]; oneOf?: true }

const lacked = ({ permissions }: AssistantAccount, needed: readonly PermissionId[]) =>
  needed.filter(permission => !hasPermission(permissions, permission))

/** Why no assistant of the account can do something, whatever it is allowed. Undefined when nothing is missing. */
export const missingForRule = (id: AssistantRuleId, account: AssistantAccount): MissingAccess | undefined => {
  if (account.isPlatformAdmin) return undefined
  const { permissions = [], anyPermission = [], administrator } = assistantRule(id)
  if (administrator) return { state: 'administrator' }
  const missing = lacked(account, permissions)
  if (missing.length > 0) return { state: 'permissions', permissions: missing }
  const none = lacked(account, anyPermission)
  return none.length > 0 && none.length === anyPermission.length
    ? { state: 'permissions', permissions: none, oneOf: true }
    : undefined
}

/**
 * Shell commands have no rule in the catalogue. On Android they need a permission, which administrators have, and in
 * containers an administrator, so that one permission decides whether there is any command at all.
 */
export const missingForShell = (account: AssistantAccount): MissingAccess | undefined => {
  const missing = account.isPlatformAdmin ? [] : lacked(account, ['automations:run-adb-shell'])
  return missing.length > 0 ? { state: 'permissions', permissions: missing } : undefined
}

/** The most that assistants of the account can do. */
export const accessOfAccount = (account: AssistantAccount): AssistantAccess =>
  account.isPlatformAdmin
    ? fullAssistantAccess
    : {
        assistantRules: Object.fromEntries(
          assistantRuleIds.map(id => [id, missingForRule(id, account) === undefined])
        ) as AssistantRules,
        shell: missingForShell(account) ? 'off' : 'any'
      }
