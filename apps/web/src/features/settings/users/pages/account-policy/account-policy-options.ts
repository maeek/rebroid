import { apiTokenExpiryDays } from '@/shared/contracts/api-token'
import {
  inactiveAccountDays,
  sessionIdleTimeoutHours,
  type AccountPolicy,
  type MfaRequirement
} from '@/shared/model/settings/account-policy'

/** A period of time as the largest whole unit, so 24 hours reads as one day and 365 days as one year. */
export type PolicyPeriod = { unit: 'never' | 'hours' | 'days' | 'years'; count: number }

const daysPeriod = (days: number): PolicyPeriod => {
  if (days === 0) return { unit: 'never', count: 0 }
  if (days % 365 === 0) return { unit: 'years', count: days / 365 }
  return { unit: 'days', count: days }
}

const hoursPeriod = (hours: number): PolicyPeriod =>
  hours % 24 === 0 ? daysPeriod(hours / 24) : { unit: 'hours', count: hours }

export const idleTimeoutOptions = sessionIdleTimeoutHours.map(hours => ({
  value: String(hours),
  period: hoursPeriod(hours)
}))

export const inactiveAccountOptions = inactiveAccountDays.map(days => ({
  value: String(days),
  period: daysPeriod(days)
}))

export const apiTokenExpiryOptions = apiTokenExpiryDays.map(days => ({
  value: String(days),
  period: daysPeriod(days)
}))

export const mfaRequirements = ['optional', 'admins', 'everyone'] as const satisfies readonly MfaRequirement[]

export const countAccountPolicyChanges = (policy: AccountPolicy, baseline: AccountPolicy) =>
  (Object.keys(policy) as (keyof AccountPolicy)[]).filter(
    key => JSON.stringify(policy[key]) !== JSON.stringify(baseline[key])
  ).length
