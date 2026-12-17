import { Suspense } from 'react'
import { SecurityAuditPageClient } from './page-client'
import { loadSecurityAuditPageData } from './page-data.server'
import { SecurityAuditPageLoading } from './page-loading'

const SecurityAuditContent = async () => {
  const data = await loadSecurityAuditPageData()
  return <SecurityAuditPageClient {...data} />
}

export const SecurityAuditPageEntry = () => (
  <Suspense fallback={<SecurityAuditPageLoading />}>
    <SecurityAuditContent />
  </Suspense>
)
