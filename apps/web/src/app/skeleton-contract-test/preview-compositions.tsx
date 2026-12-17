'use client'

import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { ConsoleDefaultsPageClient } from '@/features/platform/pages/console-defaults/page-client'
import { ConsoleDefaultsPageSkeleton } from '@/features/platform/pages/console-defaults/page-skeleton'
import { SystemVitals } from '@/features/platform/system/system-vitals'
import { ActivityEventsTable } from '@/features/settings/activity/activity-events-table'
import { ActivityPageLayout } from '@/features/settings/activity/activity-page-layout'
import { previewActivityProps } from '@/features/settings/activity/activity-preview-data'
import { GeneralSettingsForm } from '@/features/settings/general/general-settings-form'
import { PreferencesGeneralPageSkeleton } from '@/features/settings/general/pages/preferences-general/preferences-general-page-skeleton'
import { PreferencesSecurityPageClient } from '@/features/settings/security/pages/preferences-security/page-client'
import { PreferencesSecurityPageSkeleton } from '@/features/settings/security/pages/preferences-security/page-skeleton'
import { previewUsers } from '@/features/settings/users/users-preview-data'
import { UsersSettings } from '@/features/settings/users/users-settings'
import { defaultOrchestratorUiSettings, pickGeneralUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const UsersListPreview = () => (
  <UsersSettings
    initialUsers={previewUsers}
    initialGroups={[]}
    newUserPolicy={{
      passwordMinimumLength: 8,
      defaultGroupIds: ['users'],
      passwordChangeRequired: true,
      defaultLocale: 'en'
    }}
  />
)

export const GeneralSettingsPreview = ({ loading = false }: { loading?: boolean }) =>
  loading ? (
    <PreferencesGeneralPageSkeleton />
  ) : (
    <GeneralSettingsForm
      user={{
        name: 'Preview operator',
        avatarDataUrl: null,
        accentColor: 'blue',
        locale: 'en',
        localeSource: 'default',
        canEditAvatar: true
      }}
    />
  )

export const SecuritySettingsPreview = ({ loading = false }: { loading?: boolean }) =>
  loading ? <PreferencesSecurityPageSkeleton /> : <PreferencesSecurityPageClient mfaEnabled={false} />

export const ConsoleDefaultsPreview = ({ loading = false }: { loading?: boolean }) =>
  loading ? (
    <ConsoleDefaultsPageSkeleton />
  ) : (
    <ConsoleDefaultsPageClient initialSettings={pickGeneralUiSettings(defaultOrchestratorUiSettings)} />
  )

export const AppActivityPreview = () => (
  <ActivityEventsTable
    application={{ id: previewApp.id, name: previewApp.name }}
    auditRetentionDays={30}
    facets={{ actors: [], categories: [], actions: [], resourceTypes: [] }}
    filters={{ resourceType: 'device', resourceId: previewApp.id }}
    sorting={[{ id: 'createdAt', desc: true }]}
    result={{
      total: 1,
      page: 1,
      pageSize: 20,
      summary: { success: 0, failure: 1, lastEventAt: '2026-11-07T10:00:00Z' },
      events: [
        {
          id: 1,
          actorUserId: 'preview-user',
          actorLabel: 'Operator',
          actorKind: 'user',
          action: 'application.start',
          category: 'applications',
          resourceType: 'device',
          resourceId: previewApp.id,
          resourceLabel: previewApp.name,
          outcome: 'failure',
          details: { reason: 'Android boot timed out' },
          sourceIp: null,
          userAgent: null,
          createdAt: '2026-11-07T10:00:00Z'
        }
      ]
    }}
  />
)

export const ResourceChartsPreview = ({ loading }: { loading: boolean }) => (
  <SystemVitals
    statsLoading={loading}
    resourcesLoading={loading}
    stats={{
      hostname: 'rebroid-host',
      platform: 'linux',
      architecture: 'x64',
      cpu: 'Example CPU',
      cpuCores: 8,
      cpuUsagePercent: 40,
      loadAverage: 2.5,
      totalMemoryBytes: 24 * 1024 ** 3,
      availableMemoryBytes: 1024 ** 3,
      uptimeSeconds: 900_000,
      osRelease: '6.8.0-45-generic',
      nodeVersion: '24.4.0',
      rebroidVersion: 'v1.0.0',
      timeZone: 'Europe/Warsaw',
      addresses: [{ name: 'eth0', address: '192.168.1.20', cidr: '192.168.1.20/24', family: 'IPv4' }],
      cpuHistory: Array.from({ length: 50 }, (_, index): [string, number] => [
        new Date(Date.UTC(2026, 10, 7, 12, 0, index)).toISOString(),
        30 + ((index * 17) % 40)
      ])
    }}
    resources={{
      hostMemoryBytes: 24 * 1024 ** 3,
      hostCpuCores: 8,
      dockerRootAvailableBytes: 212 * 1024 ** 3,
      containersTotal: 3,
      containersRunning: 1,
      containersStopped: 2,
      managedContainersCpuUsagePercent: 12,
      managedContainersMemoryUsageBytes: 3 * 1024 ** 3,
      containerStatsCollectedAt: '2026-11-07T12:00:50Z',
      containerStatsSampled: 1,
      containers: []
    }}
  />
)

export const AuditLogPreview = () => (
  <ActivityPageLayout>
    <ActivityEventsTable {...previewActivityProps} />
  </ActivityPageLayout>
)
