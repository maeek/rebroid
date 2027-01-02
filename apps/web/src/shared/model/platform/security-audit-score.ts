import type { BadgeTone } from '@/components/ui/badge'
import type { SecurityAudit, SecurityAuditCheck, SecurityAuditStatus } from '@/shared/contracts/security-audit'

/** The summary order, most urgent first. */
export const securityAuditStatusOrder: readonly SecurityAuditStatus[] = ['attention', 'review', 'unknown', 'in_place']

/**
 * Every check once, by its worst result on any host, so that the number of servers does not change the score. A host
 * that is away adds nothing.
 */
export const worstSecurityAuditChecks = ({ checks, hosts }: Pick<SecurityAudit, 'checks' | 'hosts'>) => {
  const worst = new Map<SecurityAuditCheck['id'], SecurityAuditCheck>()
  const rank = ({ status }: SecurityAuditCheck) => securityAuditStatusOrder.indexOf(status)
  for (const check of [...checks, ...hosts.flatMap(host => host.checks ?? [])]) {
    const known = worst.get(check.id)
    if (!known || rank(check) < rank(known)) worst.set(check.id, check)
  }
  return [...worst.values()]
}

/** How many checks ended with each status. */
export const countSecurityAuditStatuses = (checks: readonly Pick<SecurityAuditCheck, 'status'>[]) => {
  const counts: Record<SecurityAuditStatus, number> = { attention: 0, review: 0, unknown: 0, in_place: 0 }
  for (const check of checks) counts[check.status] += 1
  return counts
}

/**
 * How likely each result is to be exploited, as the share of risk it adds on its own. Risks combine as
 * independent chances: score = 100 * (1 - product of (1 - weight)), so each further problem adds less
 * and a measure that is in place adds nothing.
 */
const securityAuditRiskWeights: Record<SecurityAuditStatus, number> = {
  attention: 0.25,
  review: 0.05,
  unknown: 0.03,
  in_place: 0
}

export type SecurityAuditRiskLevel = 'low' | 'moderate' | 'elevated' | 'high'

/** The upper bound (exclusive) of each level; scores from the last bound up are high. */
const riskLevelBounds: readonly [number, SecurityAuditRiskLevel][] = [
  [15, 'low'],
  [35, 'moderate'],
  [60, 'elevated']
]

export const securityAuditRisk = (checks: readonly Pick<SecurityAuditCheck, 'status'>[]) => {
  const safe = checks.reduce((product, check) => product * (1 - securityAuditRiskWeights[check.status]), 1)
  const score = Math.round(100 * (1 - safe))
  const level = riskLevelBounds.find(([bound]) => score < bound)?.[1] ?? 'high'
  return { score, level }
}

export const securityAuditRiskTone: Record<SecurityAuditRiskLevel, BadgeTone> = {
  low: 'success',
  moderate: 'warning',
  elevated: 'warning',
  high: 'danger'
}
