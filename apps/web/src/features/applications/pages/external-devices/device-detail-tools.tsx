'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { AiAgentToolsSection } from '@/features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-agent-tools-section'
import { runtimeInlineSectionClassName } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tool-definitions'
import { RuntimeToolPanelLayout } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tool-panel-layout'
import { sendBff } from '@/lib/http/bff'
import { draftWorkflowFromAdHocRunAction } from '@/server/orchestrator/automations/automation-management-actions'
import { suggestAdHocAiPromptsAction } from '@/server/orchestrator/automations/automation-run-actions'
import { rememberRecentAppAction } from '@/server/recent-apps/actions'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { LogsConsole } from '@/shared/ui/logs/logs-console'
import { ExternalDeviceConnection } from './device-connection'
import { ExternalDeviceDesktopModeCheck } from './device-desktop-mode'
import type { ExternalDevice, ExternalDeviceLogcat } from '@/shared/contracts/external-device'

export function RememberExternalDevice({ id }: { id: string }) {
  useEffect(() => {
    void rememberRecentAppAction(id)
      .then(notifyRecentAppsUpdated)
      .catch(() => undefined)
  }, [id])
  return null
}

export function ExternalDetailConnection({
  initial,
  enabled,
  canEnroll,
  canUse,
  owned,
  rememberDevices,
  resumeWorkflowHref,
  viewerAttachmentId
}: {
  initial: ExternalDevice
  enabled: boolean
  rememberDevices?: boolean
  canEnroll: boolean
  canUse: boolean
  owned: boolean
  viewerAttachmentId?: string | null
  resumeWorkflowHref?: string
}) {
  const router = useRouter()
  const [device, setDevice] = useState(initial)
  return (
    <>
      <ExternalDeviceConnection
        key={
          device.connection.state === 'offline' || device.connection.state === 'disconnected'
            ? device.id
            : (device.connection.attemptId ?? device.id)
        }
        viewerAttachmentId={viewerAttachmentId}
        device={device}
        enabled={enabled}
        canEnroll={canEnroll}
        canConnect={canUse}
        rememberDevices={rememberDevices}
        ownedByCurrentUser={owned}
        onChange={next => {
          setDevice(next)
          if (
            next.connection.state !== device.connection.state ||
            next.connection.attachmentId !== device.connection.attachmentId
          )
            router.refresh()
        }}
        onForget={() => router.replace('/devices')}
      />
      {resumeWorkflowHref && enabled && canUse && device.connection.state === 'ready' ? (
        <Button
          asChild
          className='w-fit'
        >
          <Link href={resumeWorkflowHref}>Review workflow run</Link>
        </Button>
      ) : null}
    </>
  )
}

export function ExternalDeviceDiagnostics({ device, attachmentId }: { device: ExternalDevice; attachmentId: string }) {
  const [pending, setPending] = useState(false)
  const [log, setLog] = useState<ExternalDeviceLogcat>()
  const [error, setError] = useState('')
  const read = async () => {
    setPending(true)
    setError('')
    setLog(undefined)
    try {
      setLog(
        await sendBff<ExternalDeviceLogcat>(`${externalDeviceBffPath}/${device.id}`, { action: 'logcat', attachmentId })
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read Android logs.')
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <ExternalDeviceDesktopModeCheck
        deviceId={device.id}
        attachmentId={attachmentId}
      />
      <Section
        title='Android logs'
        surface='panel'
      >
        <MutationButton
          className='w-fit'
          variant='outline'
          pending={pending}
          pendingLabel='Reading…'
          onClick={() => void read()}
        >
          Read Android logs
        </MutationButton>
        {error ? <Notice tone='danger'>{error}</Notice> : null}
        {log ? (
          <LogsConsole
            log={log}
            emptyMessage='No recent log entries.'
            outputLabel='Recent Android logs'
            outputClassName='max-h-80'
          />
        ) : null}
      </Section>
    </>
  )
}

export function ExternalDeviceAgent({
  device,
  attachmentId,
  canSaveWorkflow,
  contextualSuggestionsEnabled
}: {
  device: ExternalDevice
  attachmentId: string
  canSaveWorkflow: boolean
  contextualSuggestionsEnabled: boolean
}) {
  return (
    <RuntimeToolPanelLayout toolId='ai-agent'>
      <AiAgentToolsSection
        app={{ id: device.id, name: device.name, running: true, attachmentId }}
        className={runtimeInlineSectionClassName}
        canSaveWorkflow={canSaveWorkflow}
        contextualSuggestionsEnabled={contextualSuggestionsEnabled}
        draftWorkflowFromRun={draftWorkflowFromAdHocRunAction}
        generatePromptSuggestions={suggestAdHocAiPromptsAction}
      />
    </RuntimeToolPanelLayout>
  )
}
