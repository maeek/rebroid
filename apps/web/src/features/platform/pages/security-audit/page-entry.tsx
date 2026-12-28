import { SecurityAuditPageClient } from './page-client'
import { loadSecurityAuditPageData } from './page-data.server'

export const SecurityAuditPageEntry = async () => {
  const data = await loadSecurityAuditPageData()
  return <SecurityAuditPageClient {...data} />
}
