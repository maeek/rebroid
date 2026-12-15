import { z } from 'zod'
import { apiTokenExpiryDays } from '@/shared/contracts/api-token'
import { defaultUserGroupId } from '@/shared/permissions/effective-access'
import type { Locale } from '@/i18n/locales'

const mfaRequirements = ['optional', 'admins', 'everyone'] as const
export type MfaRequirement = (typeof mfaRequirements)[number]

export const accountPolicyLimits = {
  lockoutAttempts: { min: 3, max: 100 },
  lockoutWindowMinutes: { min: 1, max: 1440 },
  sourceAttemptLimit: { min: 10, max: 1000 },
  mfaGraceDays: { min: 0, max: 90 },
  sessionLifetimeDays: { min: 1, max: 365 },
  maxSessionsPerUser: { min: 0, max: 100 }
} as const

export const sessionIdleTimeoutHours = [0, 1, 8, 24, 168] as const
export const inactiveAccountDays = [0, 90, 180, 365] as const

const int = ({ min, max }: { min: number; max: number }) => z.int().min(min).max(max)
const oneOf = <Value extends number>(values: readonly Value[]) =>
  z.number().refine((value): value is Value => values.includes(value as Value))

/** Account rules an administrator edits. The minimum password length lives with the web settings. */
export const accountPolicyInputSchema = z.strictObject({
  lockoutAttempts: int(accountPolicyLimits.lockoutAttempts),
  lockoutWindowMinutes: int(accountPolicyLimits.lockoutWindowMinutes),
  sourceAttemptLimit: int(accountPolicyLimits.sourceAttemptLimit),
  mfaRequirement: z.enum(mfaRequirements),
  mfaGraceDays: int(accountPolicyLimits.mfaGraceDays),
  sessionLifetimeDays: int(accountPolicyLimits.sessionLifetimeDays),
  sessionIdleTimeoutHours: oneOf(sessionIdleTimeoutHours),
  maxSessionsPerUser: int(accountPolicyLimits.maxSessionsPerUser),
  apiTokenMaxExpiryDays: oneOf(apiTokenExpiryDays),
  defaultGroupIds: z.array(z.string().min(1).max(200)).max(200),
  newUsersChangePassword: z.boolean(),
  disableInactiveAfterDays: oneOf(inactiveAccountDays),
  usersEditAvatar: z.boolean()
})

export type AccountPolicyInput = z.infer<typeof accountPolicyInputSchema>

/** The stored policy also records when two-factor authentication became required, which starts the grace period. */
export type StoredAccountPolicy = AccountPolicyInput & { mfaRequiredSince: number | null }

/** Defaults keep the behaviour from before the policy existed. */
export const defaultAccountPolicy: AccountPolicyInput = {
  lockoutAttempts: 10,
  lockoutWindowMinutes: 15,
  sourceAttemptLimit: 50,
  mfaRequirement: 'optional',
  mfaGraceDays: 7,
  sessionLifetimeDays: 30,
  sessionIdleTimeoutHours: 0,
  maxSessionsPerUser: 0,
  apiTokenMaxExpiryDays: 365,
  defaultGroupIds: [defaultUserGroupId],
  newUsersChangePassword: true,
  disableInactiveAfterDays: 0,
  usersEditAvatar: true
}

/** Reads a stored document field by field, so one invalid value falls back alone. */
export const normalizeStoredAccountPolicy = (value: unknown): StoredAccountPolicy => {
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const fields = accountPolicyInputSchema.shape
  const policy = Object.fromEntries(
    (Object.keys(defaultAccountPolicy) as (keyof AccountPolicyInput)[]).map(key => {
      const parsed = fields[key].safeParse(stored[key])
      return [key, parsed.success ? parsed.data : defaultAccountPolicy[key]]
    })
  ) as AccountPolicyInput
  const since = stored.mfaRequiredSince
  return {
    ...policy,
    mfaRequiredSince:
      policy.mfaRequirement !== 'optional' && typeof since === 'number' && Number.isFinite(since) ? since : null
  }
}

const requirementRank: Record<MfaRequirement, number> = { optional: 0, admins: 1, everyone: 2 }

/** A stricter requirement restarts the grace period; a looser or unchanged one keeps it. */
export const nextMfaRequiredSince = (previous: StoredAccountPolicy, requirement: MfaRequirement, now: number) => {
  if (requirement === 'optional') return null
  if (requirementRank[requirement] > requirementRank[previous.mfaRequirement] || previous.mfaRequiredSince === null) {
    return now
  }
  return previous.mfaRequiredSince
}

export const mfaRequiredFor = (policy: Pick<AccountPolicyInput, 'mfaRequirement'>, isPlatformAdmin: boolean) =>
  policy.mfaRequirement === 'everyone' || (policy.mfaRequirement === 'admins' && isPlatformAdmin)

const dayMs = 86_400_000

/** When an account without two-factor authentication must set it up, or null when it need not. */
export const mfaSetupDeadline = (
  policy: StoredAccountPolicy,
  user: { isPlatformAdmin: boolean; mfaEnabled: boolean; createdAt: string }
) => {
  if (user.mfaEnabled || !mfaRequiredFor(policy, user.isPlatformAdmin)) return null
  const createdAt = Date.parse(user.createdAt)
  const start = Math.max(policy.mfaRequiredSince ?? 0, Number.isFinite(createdAt) ? createdAt : 0)
  return start + policy.mfaGraceDays * dayMs
}

/** What the create-user dialog needs to start a new account under the policy. */
export type NewUserPolicy = {
  passwordMinimumLength: number
  defaultGroupIds: readonly string[]
  passwordChangeRequired: boolean
  defaultLocale: Locale
}

/** Everything the account policy page edits, including the minimum password length and new accounts' language from the web settings. */
export type AccountPolicy = AccountPolicyInput & { passwordMinimumLength: number; defaultLocale: Locale }

/** The editable part of a stored policy. */
export const accountPolicyInputOf = (stored: StoredAccountPolicy): AccountPolicyInput =>
  Object.fromEntries(
    (Object.keys(defaultAccountPolicy) as (keyof AccountPolicyInput)[]).map(key => [key, stored[key]])
  ) as AccountPolicyInput
