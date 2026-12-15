import { Suspense } from 'react'
import { AccountPolicyPageClient } from './page-client'
import { getAccountPolicyPageData } from './page-data.server'
import { AccountPolicyPageSkeleton } from './page-skeleton'

const AccountPolicyContent = async () => {
  const { initialPolicy, groups } = await getAccountPolicyPageData()
  return (
    <AccountPolicyPageClient
      initialPolicy={initialPolicy}
      groups={groups}
    />
  )
}

export default function AccountPolicyPageEntry() {
  return (
    <Suspense fallback={<AccountPolicyPageSkeleton />}>
      <AccountPolicyContent />
    </Suspense>
  )
}
