'use client'

import { Section } from '@/components/ui/section'
import { editorSectionClassName } from '@/components/ui/surface'
import { readApplicationRuntimeStats } from '@/features/applications/viewer/diagnostics/read-application-runtime-stats'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { LiveResourcesSection } from '@/shared/ui/platform/live-resources/live-resources-section'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

/** The configured limits, shown with the live usage on the diagnostics page. */
const appResourceLimitFields = (app?: AppDefinition): DetailField[] => [
  { label: 'Memory limit', value: app?.memoryLimitMb === null ? 'Runtime default' : `${app?.memoryLimitMb} MB` },
  { label: 'CPU limit', value: app?.cpuLimitCpus === null ? 'Runtime default' : `${app?.cpuLimitCpus} cores` },
  {
    label: 'Idle timeout',
    value: app?.inactivityTimeoutSeconds === -1 ? 'Unlimited' : `${app?.inactivityTimeoutSeconds} seconds`
  }
]

/** Live CPU, memory and network usage while the device runs, with its configured limits. */
export const AppResourceUsage = ({ app, loading = false }: { app?: AppDefinition; loading?: boolean }) => {
  const running = app?.status === 'running'
  const limits = (
    <DetailFields
      // Without graphs, the section title already names the limits.
      title={running ? 'Limits' : undefined}
      loading={loading}
      fields={appResourceLimitFields(app)}
    />
  )
  if (running && app)
    return (
      <LiveResourcesSection
        // A new runtime starts a new history.
        key={app.containerId ?? 'runtime'}
        title='Resources'
        queryKey={['applications', app.id, 'runtime', 'stats']}
        readStats={signal => readApplicationRuntimeStats(app.id, signal)}
      >
        {limits}
      </LiveResourcesSection>
    )
  return (
    <Section
      title='Resources'
      description={loading ? undefined : 'Live CPU, memory and network graphs appear while the device runs.'}
      surface='plain'
      headingSpacing='compact'
      className={editorSectionClassName}
    >
      {limits}
    </Section>
  )
}
