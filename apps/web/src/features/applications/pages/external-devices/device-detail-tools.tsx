'use client'

import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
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
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { forgetSeenMachines } from '@/shared/model/machines/seen-machines'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { LogsConsole } from '@/shared/ui/logs/logs-console'
import { ExternalDeviceConnection } from './device-connection'
import { ExternalDeviceDesktopModeCheck } from './device-desktop-mode'
import type { ExternalDevice, ExternalDeviceLogcat } from '@/shared/contracts/external-device'
import type { Route } from 'next'

export function RememberExternalDevice({ id }: { id: string }) {
  useEffect(() => {
    rememberRecentApp(id)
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
  resumeWorkflowHref?: Route
}) {
  const t = useTranslations('applications.externalDevices.tools')
  const router = useRouter()
  const client = useQueryClient()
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
        onForget={() => {
          forgetSeenMachines(client)
          router.replace(pagePath('/machines'))
        }}
      />
      {resumeWorkflowHref && enabled && canUse && device.connection.state === 'ready' ? (
        <Button
          asChild
          className='w-fit'
        >
          <Link href={resumeWorkflowHref}>{t('reviewWorkflowRun')}</Link>
        </Button>
      ) : null}
    </>
  )
}

export function ExternalDeviceDiagnostics({ device, attachmentId }: { device: ExternalDevice; attachmentId: string }) {
  const t = useTranslations('applications.externalDevices.tools')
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
      setError(cause instanceof Error ? cause.message : t('logsFailed'))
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
        title={t('logsTitle')}
        surface='panel'
      >
        <MutationButton
          className='w-fit'
          variant='outline'
          pending={pending}
          pendingLabel={t('reading')}
          onClick={() => void read()}
        >
          {t('readLogs')}
        </MutationButton>
        {error ? <Notice tone='danger'>{error}</Notice> : null}
        {log ? (
          <LogsConsole
            output={{ label: t('recentLogs'), className: 'max-h-80' }}
            log={log}
            emptyMessage={t('noLogs')}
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
