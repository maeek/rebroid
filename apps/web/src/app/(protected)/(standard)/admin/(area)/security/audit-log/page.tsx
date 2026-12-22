import { SecurityAuditLogPageEntry } from '@/features/settings/activity/pages/security-audit-log/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import type { AuditSearchParams } from '@/shared/contracts/audit'

export const generateMetadata = pageMetadata('/admin/security/audit-log')

export default function SecurityAuditLogPage({ searchParams }: { searchParams?: Promise<AuditSearchParams> }) {
  return <SecurityAuditLogPageEntry searchParams={searchParams} />
}
