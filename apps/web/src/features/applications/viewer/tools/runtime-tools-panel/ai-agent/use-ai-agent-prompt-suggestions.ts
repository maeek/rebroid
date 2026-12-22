import { useEffect, useState } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import type { AiAgentTarget } from './ai-agent-target'
import type { AutomationAiModelCatalogProvider } from '@/shared/contracts/ai-provider'
import type { AiPromptSuggestion, SuggestAdHocAiPromptsInput } from '@/shared/contracts/automation'

export type GeneratePromptSuggestions = (
  input: SuggestAdHocAiPromptsInput
) => Promise<ActionResult<{ suggestions: AiPromptSuggestion[] }>>

export const useAiAgentPromptSuggestions = ({
  visible,
  app,
  contextualSuggestionsEnabled,
  fallbackSuggestions,
  generatePromptSuggestions,
  selectedModel,
  selectedProvider
}: {
  visible: boolean
  app: AiAgentTarget
  contextualSuggestionsEnabled: boolean
  fallbackSuggestions: AiPromptSuggestion[]
  generatePromptSuggestions?: GeneratePromptSuggestions
  selectedModel: AutomationAiModelCatalogProvider['models'][number] | undefined
  selectedProvider: AutomationAiModelCatalogProvider | undefined
}) => {
  const contextualAvailable = Boolean(
    contextualSuggestionsEnabled && generatePromptSuggestions && selectedProvider && selectedModel
  )
  // Generated suggestions; the fallback shows until some arrive and whenever contextual suggestions are off.
  const [suggestions, setSuggestions] = useState<AiPromptSuggestion[] | null>(null)
  useValueChange([contextualAvailable], () => {
    if (!contextualAvailable) setSuggestions(null)
  })
  useEffect(() => {
    if (!contextualSuggestionsEnabled || !generatePromptSuggestions || !selectedProvider || !selectedModel) return
    if (!visible) return

    let cancelled = false
    void generatePromptSuggestions({
      targetDeviceId: app.id,
      ...(app.attachmentId && { attachmentId: app.attachmentId }),
      appName: app.name,
      profileMode: app.profileMode,
      profileName: app.profileName,
      conversation: [],
      recentEvents: [],
      providerId: selectedProvider.id,
      modelId: selectedModel.id
    })
      .then(unwrapActionResult)
      .then(result => {
        if (cancelled || result.suggestions.length === 0) return
        setSuggestions(result.suggestions)
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [
    visible,
    app.id,
    app.attachmentId,
    app.name,
    app.profileMode,
    app.profileName,
    contextualSuggestionsEnabled,
    fallbackSuggestions,
    generatePromptSuggestions,
    selectedModel,
    selectedProvider
  ])

  return contextualAvailable && suggestions ? suggestions : fallbackSuggestions
}
