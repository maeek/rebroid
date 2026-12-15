import { apiTokenExpiryDays } from '@/shared/contracts/api-token'
import {
  inactiveAccountDays,
  sessionIdleTimeoutHours,
  type AccountPolicy,
  type MfaRequirement
} from '@/shared/model/settings/account-policy'

const idleLabels: Record<(typeof sessionIdleTimeoutHours)[number], string> = {
  0: 'Never',
  1: 'After 1 hour',
  8: 'After 8 hours',
  24: 'After 1 day',
  168: 'After 7 days'
}

const inactiveLabels: Record<(typeof inactiveAccountDays)[number], string> = {
  0: 'Never',
  90: 'After 90 days',
  180: 'After 180 days',
  365: 'After 1 year'
}

export const idleTimeoutOptions = sessionIdleTimeoutHours.map(hours => ({
  value: String(hours),
  label: idleLabels[hours]
}))

export const inactiveAccountOptions = inactiveAccountDays.map(days => ({
  value: String(days),
  label: inactiveLabels[days]
}))

export const apiTokenExpiryOptions = apiTokenExpiryDays.map(days => ({
  value: String(days),
  label: days === 365 ? '1 year' : `${days} days`
}))

export const mfaRequirementOptions = [
  { value: 'optional', label: 'Optional' },
  { value: 'admins', label: 'Administrators' },
  { value: 'everyone', label: 'Everyone' }
] as const satisfies readonly { value: MfaRequirement; label: string }[]

export const countAccountPolicyChanges = (policy: AccountPolicy, baseline: AccountPolicy) =>
  (Object.keys(policy) as (keyof AccountPolicy)[]).filter(
    key => JSON.stringify(policy[key]) !== JSON.stringify(baseline[key])
  ).length
