import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { pagePath, withQuery } from '@/shared/navigation/path'
import type { ChatTurn } from './ai-agent-chat-utils'
import type { AutomationAiModelCatalogProvider } from '@/shared/contracts/ai-provider'
import type { AutomationYamlDraft } from '@rebroid/core/automation/yaml-draft'

export type DraftWorkflowFromRun = (input: {
  runId: string
  providerId?: string
  modelId?: string
  visionProviderId?: string
  visionModelId?: string
}) => Promise<AutomationYamlDraft>

export const useAiAgentWorkflowDraft = ({
  draftWorkflowFromRun,
  openWorkflowDraft,
  selectedModel,
  selectedProvider,
  selectedVisionModel,
  selectedVisionProvider
}: {
  draftWorkflowFromRun?: DraftWorkflowFromRun
  openWorkflowDraft?: () => void
  selectedModel: AutomationAiModelCatalogProvider['models'][number] | undefined
  selectedProvider: AutomationAiModelCatalogProvider | undefined
  selectedVisionModel: AutomationAiModelCatalogProvider['models'][number] | undefined
  selectedVisionProvider: AutomationAiModelCatalogProvider | undefined
}) => {
  const t = useTranslations('viewer.ai.save')
  const [draftingRunId, setDraftingRunId] = useState<string | null>(null)

  const saveTurnAsWorkflow = async (turn: ChatTurn) => {
    if (!turn.run || !selectedProvider || !selectedModel || !draftWorkflowFromRun || draftingRunId) return
    setDraftingRunId(turn.run.id)
    try {
      const draft = await draftWorkflowFromRun({
        runId: turn.run.id,
        providerId: selectedProvider.id,
        modelId: selectedModel.id,
        ...(selectedVisionProvider && selectedVisionModel
          ? {
              visionProviderId: selectedVisionProvider.id,
              visionModelId: selectedVisionModel.id
            }
          : {})
      })
      storePendingAutomationDraft({ yaml: draft.yaml, ownerUserId: turn.run.ownerUserId, sourceRunId: turn.run.id })
      if (openWorkflowDraft) {
        openWorkflowDraft()
      } else {
        window.location.href = withQuery(pagePath('/automations/workflows/new'), { type: 'android' })
      }
    } catch (draftError) {
      toast({
        title: t('failed'),
        description: draftError instanceof Error ? draftError.message : t('unknown'),
        variant: 'danger'
      })
    } finally {
      setDraftingRunId(null)
    }
  }

  return { draftingRunId, saveTurnAsWorkflow }
}
