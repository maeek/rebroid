import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { StarterText } from './workflow-starters'

/** The texts of the starters in the active language. */
export const useStarterText = (): StarterText => {
  const t = useTranslations('workflowStarters')
  return useMemo(() => ({ title: id => t(`starter.${id}.title`), step: key => t(`step.${key}`) }), [t])
}
