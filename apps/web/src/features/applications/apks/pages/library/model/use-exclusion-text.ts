import { useTranslations } from 'next-intl'
import type { ActionExclusion } from './library-grid'

/** Reads an action exclusion in the active language. */
export const useExclusionText = () => {
  const t = useTranslations('applications.apks.exclusion')
  return (exclusion: ActionExclusion) =>
    exclusion.id === 'inUse' ? t('inUse', { apps: exclusion.apps.join(', ') }) : t(exclusion.id)
}
