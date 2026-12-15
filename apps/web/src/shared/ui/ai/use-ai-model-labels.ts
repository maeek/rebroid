import { useTranslations } from 'next-intl'
import { aiModelDisplayName, type AiModelRole, type AiProviderKind } from '@/shared/model/ai-model-catalog'

/** AI model names, provider kinds and model roles in the active language. Model and provider names stay as sent. */
export const useAiModelLabels = () => {
  const t = useTranslations('sharedModel.aiModel')
  return {
    modelName: (model: Parameters<typeof aiModelDisplayName>[0]) => aiModelDisplayName(model) ?? t('none'),
    providerKind: (kind: AiProviderKind) => t(`providerKind.${kind}`),
    role: (role: AiModelRole) => t(`role.${role}`)
  }
}
