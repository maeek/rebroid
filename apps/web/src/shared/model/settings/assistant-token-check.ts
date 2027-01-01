import { hasPermission, type PermissionId, type PermissionMap } from '@/shared/permissions/permissions'
import { assistantRule, featureOfRule, ruleAllows, type AssistantRuleId, type AssistantRules } from './assistant-rules'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** A token of an assistant with what decides, besides the rules, what it can do. */
export type AssistantToken = {
  id: string
  name: string
  scopes: readonly ApiTokenScope[]
  expiresAt: number
  owner: {
    name: string
    isPlatformAdmin: boolean
    permissions: PermissionMap
    /** False while none of the account's tokens is accepted, such as that of a disabled account. */
    usesTokens: boolean
  }
}

/** Whether an allowed action works with a token, or the first thing that is in its way. */
export type AssistantTokenCheck =
  | { state: 'works' }
  | { state: 'feature' }
  | { state: 'account' }
  | { state: 'token'; scope: ApiTokenScope }
  | { state: 'administrator' }
  /** The owner lacks each of the permissions, or has none of those of which one is enough. */
  | { state: 'owner'; permissions: readonly PermissionId[]; oneOf?: true }

/** Scopes that cover a rule besides its own. */
const otherScopes: Partial<Record<AssistantRuleId, readonly ApiTokenScope[]>> = {
  'vm.read': ['virtual-machines:use'],
  'workspace.read': ['container-workspaces:use'],
  'docker.read': ['containers:use'],
  'workflow.read': ['runs:read', 'webhooks:read'],
  'workflow.triggers': ['webhooks:write'],
  'admin.read': ['users:read', 'groups:read', 'audit:read'],
  'admin.users': ['groups:write'],
  'admin.delete': ['users:write', 'groups:write']
}

const missingPermissions = ({ owner }: AssistantToken, permissions: readonly PermissionId[]) =>
  owner.isPlatformAdmin ? [] : permissions.filter(permission => !hasPermission(owner.permissions, permission))

/** Says nothing about the rules of the administrator, which decide first. */
export const checkAssistantRule = (
  id: AssistantRuleId,
  token: AssistantToken,
  isFeatureOff: (key: FeatureFlagKey) => boolean
): AssistantTokenCheck => {
  const { scope, permissions = [], anyPermission = [], administrator } = assistantRule(id)
  const feature = featureOfRule(id)
  if (!token.owner.usesTokens) return { state: 'account' }
  if (feature && isFeatureOff(feature)) return { state: 'feature' }
  if (scope && ![scope, ...(otherScopes[id] ?? [])].some(one => token.scopes.includes(one)))
    return { state: 'token', scope }
  if (administrator && !token.owner.isPlatformAdmin) return { state: 'administrator' }
  const missing = missingPermissions(token, permissions)
  if (missing.length > 0) return { state: 'owner', permissions: missing }
  const lacked = missingPermissions(token, anyPermission)
  if (lacked.length > 0 && lacked.length === anyPermission.length)
    return { state: 'owner', permissions: lacked, oneOf: true }
  return { state: 'works' }
}

/**
 * Shell commands have no rule in the catalogue. On Android they need a permission, which administrators have, and in
 * containers an administrator, so that one permission decides whether there is any command at all.
 */
export const checkAssistantShell = (token: AssistantToken): AssistantTokenCheck => {
  if (!token.owner.usesTokens) return { state: 'account' }
  if (!token.scopes.includes('machines:shell')) return { state: 'token', scope: 'machines:shell' }
  const missing = missingPermissions(token, ['automations:run-adb-shell'])
  return missing.length > 0 ? { state: 'owner', permissions: missing } : { state: 'works' }
}

/** How many of the allowed actions work with a token, and what is in the way of the others. */
export const summarizeTokenChecks = (
  ids: readonly AssistantRuleId[],
  rules: AssistantRules,
  check: (id: AssistantRuleId) => AssistantTokenCheck | undefined
) => {
  const allowed = ids.filter(id => ruleAllows(rules, id))
  const count = (...states: AssistantTokenCheck['state'][]) =>
    allowed.filter(id => states.includes(check(id)?.state ?? 'works')).length
  return {
    allowed: allowed.length,
    works: count('works'),
    token: count('token'),
    owner: count('owner', 'administrator'),
    feature: count('feature')
  }
}
