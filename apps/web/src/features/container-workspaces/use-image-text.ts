import { useCallback } from 'react'
import { useTranslations } from 'next-intl'

/** How the console words an image, or the orchestrator's name of one this console does not know. */
export const useImageText = () => {
  const t = useTranslations('containerWorkspaces.images')
  return useCallback(
    ({ id, name }: { id: string; name: string }): { title: string; description?: string } =>
      id === 'browser' || id === 'desktop'
        ? { title: t(`${id}.title`), description: t(`${id}.description`) }
        : { title: name },
    [t]
  )
}
