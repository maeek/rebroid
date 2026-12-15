import { useTranslations } from 'next-intl'
import { recommendAiModelForAutomation } from '@/features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-model-recommendation'
import { toast } from '@/hooks/use-toast'
import type { ChatTurn } from './ai-agent-chat-utils'
import type { AiAgentTarget } from './ai-agent-target'
import type { AutomationAiModelCatalogProvider } from '@/shared/contracts/ai-provider'

const safeExportName = (app: AiAgentTarget) =>
  app.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || app.id

export const useAiAgentConversationExport = ({
  adHocTimeoutMs,
  app,
  selectedModel,
  selectedProvider,
  selectedVisionModel,
  selectedVisionProvider,
  turns
}: {
  adHocTimeoutMs: number
  app: AiAgentTarget
  selectedModel: AutomationAiModelCatalogProvider['models'][number] | undefined
  selectedProvider: AutomationAiModelCatalogProvider | undefined
  selectedVisionModel: AutomationAiModelCatalogProvider['models'][number] | undefined
  selectedVisionProvider: AutomationAiModelCatalogProvider | undefined
  turns: ChatTurn[]
}) => {
  const t = useTranslations('viewer.ai.export')
  const exportConversation = () => {
    if (turns.length === 0) return
    try {
      const exportedAt = new Date().toISOString()
      const payload = {
        exportedAt,
        app: {
          id: app.id,
          name: app.name,
          profileMode: app.profileMode,
          profileName: app.profileName,
          status: app.status,
          lifecycleStage: app.lifecycleStage
        },
        planner: selectedProvider && selectedModel ? { provider: selectedProvider, model: selectedModel } : null,
        vision:
          selectedVisionProvider && selectedVisionModel
            ? { provider: selectedVisionProvider, model: selectedVisionModel }
            : null,
        modelRecommendations: {
          planner: selectedModel ? recommendAiModelForAutomation(selectedModel) : null,
          vision: selectedVisionModel ? recommendAiModelForAutomation(selectedVisionModel) : null
        },
        sharedMultimodalMode: Boolean(
          selectedProvider &&
          selectedModel &&
          selectedVisionProvider &&
          selectedVisionModel &&
          selectedProvider.id === selectedVisionProvider.id &&
          selectedModel.id === selectedVisionModel.id &&
          selectedModel.roles.includes('vision')
        ),
        timeoutMs: adHocTimeoutMs,
        turns
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `rebroid-ai-conversation-${safeExportName(app)}-${exportedAt.replace(/[:.]/g, '-')}.json`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (exportError) {
      toast({
        title: t('failed'),
        description: exportError instanceof Error ? exportError.message : t('unknown'),
        variant: 'danger'
      })
    }
  }

  return exportConversation
}
