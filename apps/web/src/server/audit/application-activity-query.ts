import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { getWebSettings } from '@/server/web-settings/store'
import { paginationFromSearchParams } from '@/shared/model/search-params'
import { auditFiltersFromSearchParams, auditFilterValuesFromFilters, auditSortFromSearchParams } from './query'
import type { AuditSearchParams } from '@/shared/contracts/audit'

export const loadApplicationActivity = async (
  applicationId: string,
  searchParams: AuditSearchParams,
  resourceType: 'device' | 'virtual_machine' = 'device'
) => {
  await requireActingAdmin()
  const settings = await getWebSettings()
  const filters = {
    ...auditFiltersFromSearchParams(searchParams),
    resourceType,
    resourceId: applicationId
  }
  const sorting = auditSortFromSearchParams(searchParams)
  return {
    auditRetentionDays: settings.auditRetentionDays,
    facets: { actors: [], categories: [], actions: [], resourceTypes: [] },
    filters: auditFilterValuesFromFilters(filters),
    result: listAuditEvents(filters, { ...paginationFromSearchParams(searchParams), sorting }),
    sorting
  }
}
