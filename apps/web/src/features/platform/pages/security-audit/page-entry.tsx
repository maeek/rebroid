import { SecurityAuditPageClient } from './page-client'
import { loadSecurityAuditPageData } from './page-data.server'

export const SecurityAuditPageEntry = async () => <SecurityAuditPageClient source={await loadSecurityAuditPageData()} />
