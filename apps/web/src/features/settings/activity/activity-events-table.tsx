'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { auditActionLabel, auditActorLabel, auditTargetLabel } from '@/shared/model/audit-event-presentation'
import { serializeSortParam } from '@/shared/model/search-params'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { ActivityProvider, useActivityController, useActivityData } from './activity-context'
import styles from './activity-events.module.css'
import { compactActivityParams } from './activity-format'
import {
  ActivityEventInspectorPanel,
  ActivityEventInspectorSheet,
  useDockedActivityInspector
} from './details/activity-event-inspector'
import { ActivityPurgeDialog } from './dialogs/activity-purge-dialog'
import { ActivityRetentionDialog } from './dialogs/activity-retention-dialog'
import { ActivityFilterPanel } from './filters/activity-filter-panel'
import { ActivitySummary } from './summary/activity-summary'
import { ActivityEventsDataTable } from './table/activity-events-data-table'
import { ActivityEventsPagination } from './table/activity-events-pagination'
import { ActivityEventsActions, ActivityEventsRefresh } from './table/activity-events-toolbar'
import { useAuditMessages } from './use-audit-messages'
import type { ActivityEventsTableProps } from './activity-types'
import type { AuditEvent, AuditSearchHit } from '@/shared/contracts/audit'

const ActivityEventsContent = () => {
  const t = useTranslations('settingsActivity')
  const audit = useAuditMessages()
  const controller = useActivityController()
  const { application, filters, loading, sorting } = useActivityData()
  const { observe: observeInspectorRoom, docked: roomToDock } = useDockedActivityInspector()
  // A device's tab shares the screen with its live display: a docked panel would leave the grid only stacked
  // cards, so event details always open in the sheet there.
  const docked = !application && roomToDock
  const inspectHit = async (id: number) => {
    const params = new URLSearchParams({ id: String(id) })
    if (application) {
      params.set('deviceId', application.id)
      if (application.resourceType) params.set('resourceType', application.resourceType)
    }
    try {
      controller.setSelectedEvent(await getBff<AuditEvent>(`/api/bff/search/activity?${params}`))
    } catch {
      toast({ title: t('search.eventUnavailable'), variant: 'danger' })
    }
  }
  const activeFilters = controller.activeFilters.filter(
    filter => filter.key !== 'search' && (!application || !['resourceType', 'resourceId'].includes(filter.key))
  )
  return (
    <>
      {application ? null : <ActivitySummary />}
      <Section
        surface='plain'
        className={cn(styles.activity, application && styles.appActivity)}
        aria-label={application ? t('search.appRegion') : undefined}
        headingSpacing='default'
        contentClassName='gap-4'
      >
        <DataGridWorkspace
          search={{
            value: controller.localFilters.search ?? '',
            applied: filters.search ?? '',
            locallyByDefault: true,
            scope: application ? 'deviceActivity' : 'auditLog',
            placeholder: application ? t('search.appPlaceholder') : t('search.auditPlaceholder'),
            label: t('search.label'),
            items: () =>
              controller.rows.map(event => ({
                key: String(event.id),
                title: auditActionLabel(event.action, audit),
                detail: [auditActorLabel(event, audit), auditTargetLabel(event, audit), event.createdAt].join(' · '),
                open: () => void inspectHit(event.id)
              })),
            remoteItems: async (q, signal) => {
              const params = compactActivityParams({ ...filters, sort: serializeSortParam(sorting) })
              const rows = await sendBff<AuditSearchHit[]>(
                '/api/bff/search/activity',
                { q, deviceId: application?.id, resourceType: application?.resourceType, params: params.toString() },
                'POST',
                signal
              )
              return rows.map(({ id, title, detail }) => ({
                key: String(id),
                title,
                detail,
                open: () => void inspectHit(id)
              }))
            },
            onChange: controller.setSearchDraft,
            onSubmit: value => controller.setFilterValue('search', value.trim() || undefined)
          }}
          filter={{
            content: application ? undefined : <ActivityFilterPanel />,
            title: t('filter.title'),
            description: t('filter.description'),
            active: activeFilters.map(filter => ({
              ...filter,
              id: filter.key,
              onRemove: () => controller.removeFilter(filter.key)
            })),
            onReset: controller.resetFilters
          }}
          disabled={loading}
          updating={controller.isNavigating}
          searchActions={application ? <ActivityEventsActions /> : undefined}
          actions={application ? undefined : <ActivityEventsActions />}
          refresh={<ActivityEventsRefresh />}
        >
          <div
            ref={observeInspectorRoom}
            className={styles.split}
          >
            <div className={styles.splitMain}>
              <ActivityEventsDataTable />
              <ActivityEventsPagination />
            </div>
            <ActivityEventInspectorPanel docked={docked} />
          </div>
        </DataGridWorkspace>
      </Section>

      <ActivityEventInspectorSheet docked={docked} />
      {!application ? <ActivityRetentionDialog /> : null}
      {!application ? <ActivityPurgeDialog /> : null}
    </>
  )
}

export const ActivityEventsTable = (props: ActivityEventsTableProps) => (
  <ActivityProvider
    key={props.application?.id ?? 'audit-log'}
    value={props}
  >
    <ActivityEventsContent />
  </ActivityProvider>
)
