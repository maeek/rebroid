import { useTranslations } from 'next-intl'
import { presetOf } from './access/access-presets'
import type { AssistantSummary } from '@/shared/contracts/assistant'

/** What an assistant may do in one word, and the name of its AI tool. */
export const useAssistantTexts = () => {
  const t = useTranslations('settingsAssistants')
  return {
    access: ({ access }: Pick<AssistantSummary, 'access'>) => {
      const preset = presetOf(access)
      if (!preset) return t('list.custom')
      return preset === 'everything' ? t('own.everything.name') : t(`preset.${preset}.name`)
    },
    tool: ({ tool }: Pick<AssistantSummary, 'tool'>) =>
      tool === 'other' ? t('list.otherTool') : t(`connect.tools.${tool}`)
  }
}
