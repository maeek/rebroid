import 'server-only'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { mfaRequiredFor, mfaSetupDeadline } from '@/shared/model/settings/account-policy'
import type { PublicUser } from '@/shared/contracts/auth-user'

type MfaAccount = Pick<PublicUser, 'isPlatformAdmin' | 'mfaEnabled' | 'createdAt'>

/** True once an account the policy requires to use two-factor authentication is past its grace period. */
export const mfaSetupRequired = (user: MfaAccount, now = Date.now()) => {
  const deadline = mfaSetupDeadline(readAccountPolicy(), user)
  return deadline !== null && now >= deadline
}

/** The account may not turn two-factor authentication off. */
export const mfaLocked = (user: Pick<PublicUser, 'isPlatformAdmin'>) =>
  mfaRequiredFor(readAccountPolicy(), user.isPlatformAdmin)
