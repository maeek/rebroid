import dynamic from 'next/dynamic'
import { draftWorkflowFromAdHocRunAction } from '@/server/orchestrator/automations/automation-management-actions'
import { suggestAdHocAiPromptsAction } from '@/server/orchestrator/automations/automation-run-actions'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { DownloadsToolsSection } from './files/downloads-tools-section'
import { runtimeInlineSectionClassName, type RuntimeToolId } from './runtime-tool-definitions'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

const AiAgentToolsSection = dynamic(() =>
  import('./ai-agent/ai-agent-tools-section').then(module => module.AiAgentToolsSection)
)
const AppWorkflowsSection = dynamic(() =>
  import('./workflows/app-workflows-section').then(module => module.AppWorkflowsSection)
)

export const RuntimeToolContent = ({
  app,
  initialAiContextualSuggestionsEnabled,
  onOpenWorkflowDraft,
  permissions,
  toolId
}: {
  app: AppDefinition
  initialAiContextualSuggestionsEnabled: boolean
  onOpenWorkflowDraft: () => void
  permissions: PermissionMap
  toolId: RuntimeToolId
}) => {
  const { isFeatureEnabled } = useFeatureFlags()
  if (toolId === 'files') {
    return (
      <DownloadsToolsSection
        app={app}
        permissions={permissions}
      />
    )
  }

  if (toolId === 'ai-agent') {
    return (
      <AiAgentToolsSection
        key={app.id}
        app={app}
        canSaveWorkflow={isFeatureEnabled('feature.workflows') && hasPermission(permissions, 'automations:manage')}
        className={runtimeInlineSectionClassName}
        contextualSuggestionsEnabled={initialAiContextualSuggestionsEnabled}
        draftWorkflowFromRun={draftWorkflowFromAdHocRunAction}
        generatePromptSuggestions={suggestAdHocAiPromptsAction}
        openWorkflowDraft={onOpenWorkflowDraft}
      />
    )
  }

  if (toolId === 'workflows') {
    return (
      <AppWorkflowsSection
        key={app.id}
        appId={app.id}
        canViewFullTrace={hasPermission(permissions, 'automations:manage')}
        stepTarget={
          hasPermission(permissions, 'automations:manage') && hasPermission(permissions, 'automations:run')
            ? { external: false, ready: app.status === 'running' }
            : undefined
        }
      />
    )
  }

  return null
}
