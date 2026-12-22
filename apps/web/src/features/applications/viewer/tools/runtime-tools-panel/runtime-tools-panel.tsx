'use client'

import { Suspense } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useAiAgentAvailable } from '@/features/applications/detail/ai-agent-availability'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { RuntimeToolContent } from './runtime-tool-content'
import { getRuntimeTools, type RuntimeToolId } from './runtime-tool-definitions'
import { RuntimeToolPanelLayout } from './runtime-tool-panel-layout'
import { RuntimeToolLoadingContent, RuntimeToolsPanelLoading } from './runtime-tools-panel-loading'

export const RuntimeToolsPanel = ({ toolId }: { toolId: RuntimeToolId }) => {
  const t = useTranslations('viewer.tools')
  const router = useRouter()
  const { app, initialSettings, permissions } = useApplicationViewerApp()
  const aiAgentAvailable = useAiAgentAvailable()
  const { isFeatureEnabled, isLoading } = useFeatureFlags()
  if (
    isLoading &&
    toolId !== 'files' &&
    getRuntimeTools({ aiAgentAvailable, permissions, isFeatureEnabled: () => true }).some(tool => tool.id === toolId)
  ) {
    return <RuntimeToolsPanelLoading toolId={toolId} />
  }
  const available = getRuntimeTools({ aiAgentAvailable, permissions, isFeatureEnabled }).some(
    tool => tool.id === toolId
  )
  if (!available)
    return (
      <Notice
        title={t('unavailable')}
        description={t('unavailableDescription')}
      />
    )

  return (
    <RuntimeToolPanelLayout toolId={toolId}>
      <Suspense
        key={toolId}
        fallback={<RuntimeToolLoadingContent toolId={toolId} />}
      >
        <RuntimeToolContent
          app={app}
          initialAiContextualSuggestionsEnabled={initialSettings.aiContextualSuggestionsEnabled}
          onOpenWorkflowDraft={() =>
            router.push(withQuery(pagePath('/automations/workflows/new'), { type: 'android' }))
          }
          permissions={permissions}
          toolId={toolId}
        />
      </Suspense>
    </RuntimeToolPanelLayout>
  )
}
