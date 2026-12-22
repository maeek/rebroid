'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { requestApplicationCloneAction } from '@/server/orchestrator/applications/actions/lifecycle/clone-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { useApplicationActionRunner } from './use-application-action-runner'

export const useOpenAppAsMe = () => {
  const t = useTranslations('hooks.openAppAsMe')
  const router = useRouter()
  const { isRunningAction, runAction } = useApplicationActionRunner()

  const openAppAsMe = (appId: string, onOpened?: () => void) =>
    runAction(async () => {
      const cloned = unwrapActionResult(await requestApplicationCloneAction(appId))
      toast({
        title: t('requested'),
        description: t('requestedDescription')
      })
      router.push(pagePath('/machines/android/[slug]', { slug: cloned.id }))
      onOpened?.()
    }, t('failed'))

  return { isCloning: isRunningAction, openAppAsMe }
}
