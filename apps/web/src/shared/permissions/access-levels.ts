import { allAreas, featuresOf, permissionRule, rulesOf, type AccessArea, type PermissionRule } from './access-areas'
import { allPermissionIds, hasPermission, type PermissionId, type PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** How much of an area is granted. It is never stored: it is what a set of permissions amounts to. */
export type AccessLevel = 'none' | 'view' | 'standard' | 'full'

const holds: Record<AccessLevel, (rule: PermissionRule) => boolean> = {
  none: () => false,
  view: rule => rule.level === 'view',
  standard: rule => rule.level !== undefined,
  full: () => true
}

/** The levels that differ in this area, lowest first. */
export const levelsOf = (area: AccessArea): readonly AccessLevel[] => {
  const rules = rulesOf(area)
  return (['none', 'view', 'standard', 'full'] as const).filter(
    level => level === 'none' || level === 'full' || rules.some(rule => rule.level === level)
  )
}

/** The level that grants exactly these permissions, or `custom`. A denial is more than leaving a permission out. */
export const levelIn = (area: AccessArea, permissions: PermissionMap): AccessLevel | 'custom' =>
  levelsOf(area).find(level =>
    rulesOf(area).every(rule => permissions[rule.id] === (holds[level](rule) ? true : undefined))
  ) ?? 'custom'

/** Gives the area this level and nothing else, so denials in it go too. */
export const withLevel = (area: AccessArea, permissions: PermissionMap, level: AccessLevel): PermissionMap => {
  const next = { ...permissions }
  for (const rule of rulesOf(area)) {
    if (holds[level](rule)) next[rule.id] = true
    else delete next[rule.id]
  }
  return next
}

/** What a new group starts with: its members see what they own and change nothing. */
export const newGroupPermissions: PermissionMap = allAreas
  .filter(area => levelsOf(area).includes('view'))
  .reduce<PermissionMap>((permissions, area) => withLevel(area, permissions, 'view'), {})

export type PermissionDecision = 'allow' | 'deny' | 'unset'

export const decisionOf = (permissions: PermissionMap, id: PermissionId): PermissionDecision => {
  const allowed = permissions[id]
  if (allowed === undefined) return 'unset'
  return allowed ? 'allow' : 'deny'
}

/** Granting also grants what the permission needs. Nothing else follows, because another group may grant the rest. */
export const withDecision = (
  permissions: PermissionMap,
  id: PermissionId,
  decision: PermissionDecision
): PermissionMap => {
  const next = { ...permissions }
  if (decision === 'unset') delete next[id]
  else next[id] = decision === 'allow'
  if (decision !== 'allow') return next
  const { needs = [], needsOneOf } = permissionRule(id)
  const missing = needsOneOf?.some(need => hasPermission(next, need)) === false ? [...needs, needsOneOf[0]] : needs
  return missing.reduce(
    (granted, need) => (hasPermission(granted, need) ? granted : withDecision(granted, need, 'allow')),
    next
  )
}

/** What keeps a granted permission from having an effect: one of these is missing. Empty when nothing is. */
export const missingNeeds = (permissions: PermissionMap, id: PermissionId): readonly PermissionId[] => {
  const { needs = [], needsOneOf } = permissionRule(id)
  for (const need of needs) {
    if (!hasPermission(permissions, need)) return [need]
    const deeper = missingNeeds(permissions, need)
    if (deeper.length > 0) return deeper
  }
  return needsOneOf?.some(need => hasPermission(permissions, need)) === false ? needsOneOf : []
}

/** What a permission comes to: one that is granted has no effect while something it needs is missing or off. */
export type PermissionEffect = 'allowed' | 'ineffective' | 'denied' | 'notAllowed'

export const effectOf = (
  permissions: PermissionMap,
  id: PermissionId,
  isFeatureOff: (key: FeatureFlagKey) => boolean
): PermissionEffect => {
  if (permissions[id] === undefined) return 'notAllowed'
  if (!permissions[id]) return 'denied'
  return missingNeeds(permissions, id).length > 0 || featuresOf(id).some(isFeatureOff) ? 'ineffective' : 'allowed'
}

/** The permissions that two sets decide differently, in the order of the areas. */
export const changedPermissions = (before: PermissionMap, after: PermissionMap): PermissionId[] =>
  allPermissionIds.filter(id => before[id] !== after[id])

export const countPermissionChanges = (before: PermissionMap, after: PermissionMap) =>
  changedPermissions(before, after).length
