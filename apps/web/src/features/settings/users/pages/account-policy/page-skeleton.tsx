import { useLocale } from 'next-intl'
import { defaultAccountPolicy } from '@/shared/model/settings/account-policy'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { AccountPolicyPageClient } from './page-client'

export const AccountPolicyPageSkeleton = () => (
  <AccountPolicyPageClient
    initialPolicy={{
      ...defaultAccountPolicy,
      passwordMinimumLength: passwordMinimumLengthLimits.default,
      defaultLocale: useLocale()
    }}
    groups={[]}
    loading
  />
)
