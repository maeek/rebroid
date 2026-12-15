import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { aiModelDisplayName, type AiModelRole, type AiProviderKind } from '@/shared/model/ai-model-catalog'
import type { OpenAiBillingIssue } from '@/shared/contracts/ai-provider'

/**
 * AI model names, provider kinds, model roles and OpenAI billing refusals in the active language.
 * Model and provider names stay as sent.
 */
export const useAiModelLabels = () => {
  const t = useTranslations('sharedModel.aiModel')
  return useMemo(
    () => ({
      modelName: (model: Parameters<typeof aiModelDisplayName>[0]) => aiModelDisplayName(model) ?? t('none'),
      providerKind: (kind: AiProviderKind) => t(`providerKind.${kind}`),
      role: (role: AiModelRole) => t(`role.${role}`),
      billingIssue: (code: OpenAiBillingIssue['code']) => t(`billingIssue.${code}`)
    }),
    [t]
  )
}
