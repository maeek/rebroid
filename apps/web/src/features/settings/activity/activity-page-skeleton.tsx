'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ActivityEventsTable } from './activity-events-table'
import { ActivityPageLayout } from './activity-page-layout'

export const ActivityPageSkeleton = () => {
  const search = useSearchParams()?.get('search')?.trim() || undefined

  return (
    <ActivityPageLayout>
      <ActivityEventsTable
        result={{ events: [], total: 0, page: 1, pageSize: 20, summary: { success: 0, failure: 0, lastEventAt: null } }}
        filters={{ search }}
        sorting={[{ id: 'createdAt', desc: true }]}
        facets={{ actors: [], categories: [], actions: [], resourceTypes: [] }}
        auditRetentionDays={30}
        loading
      />
    </ActivityPageLayout>
  )
}

export const AppActivityLoading = () => {
  const t = useTranslations('settingsActivity')
  return (
    <ActivityEventsTable
      application={{ id: '', name: t('loadingApplication') }}
      result={{ events: [], total: 0, page: 1, pageSize: 20, summary: { success: 0, failure: 0, lastEventAt: null } }}
      filters={{}}
      sorting={[{ id: 'createdAt', desc: true }]}
      facets={{ actors: [], categories: [], actions: [], resourceTypes: [] }}
      auditRetentionDays={30}
      loading
    />
  )
}
