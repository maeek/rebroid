import { Suspense, type ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { ExternalWorkflowRun } from '@/features/applications/pages/external-viewer/external-workflow-run'
import { AppWorkflowsSection } from '@/features/applications/viewer/tools/runtime-tools-panel/workflows/app-workflows-section'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { getWebSettings } from '@/server/web-settings/store'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { runSelectorPattern } from '@/shared/model/input-limits'
import { hasPermission } from '@/shared/permissions/permissions'
import {
  canInspectWorkflowRuns,
  canRunAiAgent,
  canSaveAgentWorkflow,
  canViewFullWorkflowTrace
} from '@/shared/permissions/workflows'
import { AvailabilityNotice } from './availability-notice'
import { DeviceDetails, DeviceDetailShell, DeviceSectionLoading } from './device-detail-layout'
import {
  ExternalDetailConnection,
  ExternalDeviceAgent,
  ExternalDeviceDiagnostics,
  RememberExternalDevice
} from './device-detail-tools'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ExternalDeviceView } from '@/shared/model/applications/external-device-links'

export async function ExternalDeviceDetail({
  id,
  search,
  renderActivity
}: {
  id: string
  search: AuditSearchParams
  renderActivity: (
    activity: Awaited<ReturnType<typeof loadApplicationActivity>> & {
      application: { id: string; name: string; href: string }
    }
  ) => ReactNode
}) {
  if (!z.uuid().safeParse(id).success) notFound()
  const t = await getTranslations('applications.externalDevices.detail')
  const user = await getCurrentUserContext()
  const manifestPromise = loadFeatureFlags()
  const device = await externalDeviceClient
    .get(id, { userId: user.ownerUserId, administrator: user.isPlatformAdmin })
    .catch(error => {
      if (error instanceof OrchestratorRequestError && error.status === 404) notFound()
      throw error
    })
  const owned = device.ownerUserId === user.ownerUserId
  if (device.transport === 'usb' && !owned) notFound()
  const canUse = owned && hasPermission(user.permissions, 'devices:use-external')
  const canEnroll = owned && hasPermission(user.permissions, 'devices:enroll-external')
  const canRun = canUse && hasPermission(user.permissions, 'automations:run')
  const manifest = await manifestPromise
  const enabled = (key: FeatureFlagKey) => isFeatureEffective(manifest, key)
  const workflowsEnabled = canRun && enabled('feature.workflows')
  const views: ExternalDeviceView[] = ['overview', 'connection']
  if (user.isPlatformAdmin) views.push('activity')
  if (canUse && hasPermission(user.permissions, 'applications:view-logs')) views.push('diagnostics')
  if (workflowsEnabled) views.push('workflows')
  if (
    canUse &&
    canRunAiAgent(user.permissions, enabled) &&
    hasPermission(user.permissions, 'applications:capture-screenshot')
  )
    views.push('ai-agent')
  const requested = Array.isArray(search.view) ? search.view[0] : search.view
  const view = views.find(candidate => candidate === requested) ?? 'overview'
  const currentAttachment =
    enabled('feature.external-devices') && device.connection.state === 'ready' ? device.connection.attachmentId : null
  const staleLink = search.attachment !== undefined && search.attachment !== currentAttachment
  const attachment = staleLink ? null : currentAttachment
  const launchWorkflow =
    views.includes('workflows') &&
    typeof search.launchWorkflow === 'string' &&
    runSelectorPattern.test(search.launchWorkflow)
      ? search.launchWorkflow
      : undefined
  const launchQuery = launchWorkflow ? '&' + new URLSearchParams({ launchWorkflow }).toString() : ''
  const connectionHref = externalDeviceHref(id, 'connection') + launchQuery
  const requiresConnection = (
    <Notice
      title={t('connectionRequiredTitle')}
      actions={
        <Button
          asChild
          variant='outline'
        >
          <Link href={connectionHref}>{t('openConnection')}</Link>
        </Button>
      }
    >
      {t('connectionRequired')}
    </Notice>
  )

  async function loadSection() {
    if (view === 'connection') {
      const availability = await externalDeviceClient
        .availability()
        .catch(() => ({ enabled: false, status: 'broker_unavailable' }) as const)
      return (
        <>
          {availability.status === 'available' ? null : (
            <AvailabilityNotice
              status={availability.status}
              administrator={user.isPlatformAdmin}
            />
          )}
          <ExternalDetailConnection
            key={device.connection.attachmentId ?? device.connection.attemptId ?? device.id}
            initial={device}
            viewerAttachmentId={attachment}
            resumeWorkflowHref={launchWorkflow ? externalDeviceHref(id, 'workflows') + launchQuery : undefined}
            enabled={availability.enabled}
            rememberDevices={availability.enabled && availability.rememberDevices === true}
            canEnroll={canEnroll}
            canUse={canUse}
            owned={owned}
          />
        </>
      )
    }
    if (view === 'activity') {
      const activity = await loadApplicationActivity(id, search)
      return renderActivity({ ...activity, application: { id, name: device.name, href: externalDeviceHref(id) } })
    }
    if (view === 'diagnostics') {
      return attachment ? (
        <ExternalDeviceDiagnostics
          key={attachment}
          device={device}
          attachmentId={attachment}
        />
      ) : (
        requiresConnection
      )
    }
    if (view === 'workflows') {
      const workflows = attachment
        ? await orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId).catch(() => [])
        : []
      let workflowRun: ReactNode = requiresConnection
      if (attachment && workflows.length) {
        workflowRun = (
          <ExternalWorkflowRun
            key={attachment}
            deviceId={id}
            attachmentId={attachment}
            workflows={workflows}
            initialWorkflowId={launchWorkflow}
          />
        )
      } else if (attachment) {
        workflowRun = <Notice>{t('noWorkflows')}</Notice>
      }
      return (
        <>
          {workflowRun}
          <AppWorkflowsSection
            appId={id}
            canViewFullTrace={canViewFullWorkflowTrace(user.permissions)}
            launch={null}
            stepTarget={
              canInspectWorkflowRuns(user.permissions)
                ? { external: true, attachmentId: attachment ?? undefined, ready: Boolean(attachment) }
                : undefined
            }
          />
        </>
      )
    }
    if (view === 'ai-agent') {
      return attachment ? (
        <ExternalDeviceAgent
          key={attachment}
          device={device}
          attachmentId={attachment}
          canSaveWorkflow={canRun && canSaveAgentWorkflow(user.permissions, enabled)}
          contextualSuggestionsEnabled={(await getWebSettings()).aiContextualSuggestionsEnabled}
        />
      ) : (
        requiresConnection
      )
    }

    return <DeviceDetails device={device} />
  }

  return (
    <DeviceDetailShell
      views={views}
      view={view}
      device={device}
      canUse={canUse}
      canConnect={enabled('feature.external-devices')}
      canDisconnect={owned || user.isPlatformAdmin}
      attachmentId={canUse ? attachment : null}
      staleLink={staleLink}
      openScreen={Boolean(search.attachment && attachment && canUse)}
    >
      {canUse || canEnroll || user.isPlatformAdmin ? <RememberExternalDevice id={id} /> : null}
      {requested && requested !== view ? <Notice>{t('viewUnavailable')}</Notice> : null}
      <Suspense
        key={view}
        fallback={
          view === 'connection' && device.connection.state === 'ready' && device.connection.attachmentId ? (
            <Notice
              loading
              title={t('checkingConnection')}
            />
          ) : (
            <DeviceSectionLoading view={view} />
          )
        }
      >
        {loadSection()}
      </Suspense>
    </DeviceDetailShell>
  )
}
