import 'server-only'
import { rulesAllowedFor } from '@/server/orchestrator/automations/assistant-rules'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { assistantRule, featureOfRule } from '@/shared/model/settings/assistant-rules'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import type { NamedAction } from './named-actions'
import type { OperationActor } from '@/server/auth/operation-actor'
import type { loadFeatureFlags } from '@/server/orchestrator/features'
import type { StepUnavailable } from '@/shared/contracts/workflow-steps'

export type Features = Awaited<ReturnType<typeof loadFeatureFlags>>

type Acting = Pick<OperationActor, 'ownerUserId' | 'isPlatformAdmin' | 'permissions' | 'scopes' | 'assistant'>

const missingPermission = ({ permissions }: Acting, action: NamedAction): PermissionId | undefined => {
  const needs = assistantRule(action.rule)
  const has = (permission: PermissionId) => hasPermission(permissions, permission)
  const missing = needs.permissions?.find(permission => !has(permission))
  const anyOf = action.permissions ?? needs.anyPermission
  return missing ?? (anyOf && !anyOf.some(has) ? anyOf[0] : undefined)
}

type MissingRight = { reason: 'administrator'; detail: '' } | { reason: 'permission'; detail: PermissionId }

/** What the account itself lacks for an action. Undefined when it lacks nothing. */
export const missingRight = (actor: Acting, action: NamedAction): MissingRight | undefined => {
  if (actor.isPlatformAdmin) return undefined
  if (assistantRule(action.rule).administrator || action.administrator) return { reason: 'administrator', detail: '' }
  const permission = missingPermission(actor, action)
  return permission === undefined ? undefined : { reason: 'permission', detail: permission }
}

/**
 * Tells of each action why an account cannot use it now, or undefined when it can. It does not look at the scopes of a
 * token. Get it anew for each request: it keeps the limits that it read.
 */
export const unavailableFor = (actor: Acting, features: Features) => {
  const allows = rulesAllowedFor(actor)
  return (action: NamedAction): StepUnavailable | undefined => {
    const feature = featureOfRule(action.rule)
    if (feature && !isFeatureEffective(features, feature)) return { reason: 'feature', detail: feature }
    const missing = missingRight(actor, action)
    if (missing) return missing
    return allows(action.rule) ? undefined : { reason: 'limit', detail: action.rule }
  }
}
