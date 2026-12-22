'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { editorSectionClassName } from '@/components/ui/surface'
import { readApplicationRuntimeStats } from '@/features/applications/viewer/diagnostics/read-application-runtime-stats'
import { useFormatters } from '@/lib/use-formatters'
import { minutesFromSeconds } from '@/shared/model/settings/idle-timeout'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { LiveResourcesSection } from '@/shared/ui/platform/live-resources/live-resources-section'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'

/** The configured limits, shown with the live usage on the diagnostics page. */
const appResourceLimitFields = (
  t: ViewerTranslator<'viewer.diagnostics.resources'>,
  formatNumber: (value: number) => string,
  app?: AppDefinition
): DetailField[] => [
  {
    label: t('memoryLimit'),
    value:
      app?.memoryLimitMb === null || app?.memoryLimitMb === undefined
        ? t('runtimeDefault')
        : t('megabytes', { size: formatNumber(app.memoryLimitMb) })
  },
  {
    label: t('cpuLimit'),
    value:
      app?.cpuLimitCpus === null || app?.cpuLimitCpus === undefined
        ? t('runtimeDefault')
        : t('cores', { count: app.cpuLimitCpus })
  },
  {
    label: t('idleTimeout'),
    value:
      app?.inactivityTimeoutSeconds === -1 || app?.inactivityTimeoutSeconds === undefined
        ? t('unlimited')
        : t('minutes', { count: minutesFromSeconds(app.inactivityTimeoutSeconds) })
  }
]

/** Live CPU, memory and network usage while the device runs, with its configured limits. */
export const AppResourceUsage = ({ app, loading = false }: { app?: AppDefinition; loading?: boolean }) => {
  const t = useTranslations('viewer.diagnostics.resources')
  const formatters = useFormatters()
  const running = app?.status === 'running'
  const limits = (
    <DetailFields
      // Without graphs, the section title already names the limits.
      title={running ? t('limits') : undefined}
      loading={loading}
      fields={appResourceLimitFields(t, formatters.number, app)}
    />
  )
  if (running && app)
    return (
      <LiveResourcesSection
        // A new runtime starts a new history.
        key={app.containerId ?? 'runtime'}
        title={t('title')}
        queryKey={['applications', app.id, 'runtime', 'stats']}
        readStats={signal => readApplicationRuntimeStats(app.id, signal)}
      >
        {limits}
      </LiveResourcesSection>
    )
  return (
    <Section
      title={t('title')}
      description={loading ? undefined : t('description')}
      surface='plain'
      headingSpacing='compact'
      className={editorSectionClassName}
    >
      {limits}
    </Section>
  )
}
