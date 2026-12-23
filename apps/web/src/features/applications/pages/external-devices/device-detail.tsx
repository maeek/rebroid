import { cache, type ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { ExternalWorkflowRun } from '@/features/applications/pages/external-viewer/external-workflow-run'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { getWebSettings } from '@/server/web-settings/store'
import { externalDeviceHref, linkedAttachment } from '@/shared/model/applications/external-device-links'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { runSelectorPattern } from '@/shared/model/input-limits'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { deviceWorkflowRunsPath } from '@/shared/model/workflows/machine-runs-path'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'
import { hasPermission } from '@/shared/permissions/permissions'
import {
  canInspectWorkflowRuns,
  canRunAiAgent,
  canSaveAgentWorkflow,
  canViewFullWorkflowTrace
} from '@/shared/permissions/workflows'
import { MachineWorkflowsSection } from '@/shared/ui/automation/machine-runs/machine-workflows-section'
import { AvailabilityNotice } from './availability-notice'
import { DeviceDetails, ExternalDeviceFrame, FrameFollowsDevice } from './device-detail-layout'
import {
  ExternalDetailConnection,
  ExternalDeviceAgent,
  ExternalDeviceDiagnostics,
  RememberExternalDevice
} from './device-detail-tools'
import type { AuditSearchParams } from '@/shared/contracts/audit'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ExternalDeviceView } from '@/shared/model/applications/external-device-links'
import type { Route } from 'next'

/** One read of the device per request, shared by its frame and the section inside it. */
const loadDevice = cache(async (id: string) => {
  if (!z.uuid().safeParse(id).success) notFound()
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
  const currentAttachment =
    enabled('feature.external-devices') && device.connection.state === 'ready' ? device.connection.attachmentId : null
  return { user, device, owned, canUse, canEnroll, canRun, enabled, views, currentAttachment }
})

/** The device's page around its sections: the screen, heading and tabs, kept while the sections change. */
export const ExternalDeviceFrameEntry = async ({ id, children }: { id: string; children: ReactNode }) => {
  const { user, device, owned, canUse, canEnroll, enabled, views, currentAttachment } = await loadDevice(id)
  return (
    <ExternalDeviceFrame
      key={device.id}
      device={device}
      views={views}
      canUse={canUse}
      canConnect={enabled('feature.external-devices')}
      canDisconnect={owned || user.isPlatformAdmin}
      currentAttachment={currentAttachment}
    >
      {canUse || canEnroll || user.isPlatformAdmin ? <RememberExternalDevice id={id} /> : null}
      {children}
    </ExternalDeviceFrame>
  )
}

type ActivityProps = Awaited<ReturnType<typeof loadApplicationActivity>> & {
  application: { id: string; name: string; href: Route }
}

/** The page of one section, inside the frame its layout keeps. */
export const externalDeviceSectionPage =
  (view: ExternalDeviceView, renderActivity?: (activity: ActivityProps) => ReactNode) =>
  async ({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<AuditSearchParams> }) => {
    const [{ id }, search] = await Promise.all([params, searchParams])
    const { user, device, owned, canUse, canEnroll, canRun, enabled, views, currentAttachment } = await loadDevice(id)
    // A section the account cannot use has no page.
    if (!views.includes(view)) notFound()
    const t = await getTranslations('applications.externalDevices.detail')
    const { attachmentId: attachment } = linkedAttachment(firstSearchParamValue(search.attachment), currentAttachment)
    const launchWorkflow =
      views.includes('workflows') &&
      typeof search.launchWorkflow === 'string' &&
      runSelectorPattern.test(search.launchWorkflow)
        ? search.launchWorkflow
        : undefined
    const connectionHref = externalDeviceHref(id, 'connection', { launchWorkflow })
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
              resumeWorkflowHref={launchWorkflow ? externalDeviceHref(id, 'workflows', { launchWorkflow }) : undefined}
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
        return renderActivity?.({
          ...activity,
          application: { id, name: device.name, href: externalDeviceHref(id, 'activity') }
        })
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
        const runnable = attachment
          ? await orchestratorAutomationsClient.listRunnableOptions(user.ownerUserId).catch(() => [])
          : []
        const workflows = runnable.filter(isAndroidWorkflow)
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
            <MachineWorkflowsSection
              endpoint={deviceWorkflowRunsPath(id)}
              canViewFullTrace={canViewFullWorkflowTrace(user.permissions)}
              stepTarget={
                canInspectWorkflowRuns(user.permissions)
                  ? { deviceId: id, external: true, attachmentId: attachment ?? undefined, ready: Boolean(attachment) }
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
      <>
        <FrameFollowsDevice device={device} />
        {await loadSection()}
      </>
    )
  }
