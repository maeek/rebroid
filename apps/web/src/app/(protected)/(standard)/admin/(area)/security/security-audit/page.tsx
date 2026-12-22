import { SecurityAuditPageEntry } from '@/features/platform/pages/security-audit/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/security/security-audit')

export default function SecurityAuditPage() {
  return <SecurityAuditPageEntry />
}
