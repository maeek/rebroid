import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { isKnownImage } from '@/shared/ui/workspace-icon/known-image'

/** What an app or desktop is for, in a few words. */
export const useImageDescription = () => {
  const t = useTranslations('containerWorkspaces.images')
  return useCallback((id: string) => (isKnownImage(id) ? t(id) : undefined), [t])
}
