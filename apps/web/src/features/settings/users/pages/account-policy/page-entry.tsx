import { AccountPolicyPageClient } from './page-client'
import { getAccountPolicyPageData } from './page-data.server'

export default async function AccountPolicyPageEntry() {
  const { initialPolicy, groups } = await getAccountPolicyPageData()
  return (
    <AccountPolicyPageClient
      initialPolicy={initialPolicy}
      groups={groups}
    />
  )
}
