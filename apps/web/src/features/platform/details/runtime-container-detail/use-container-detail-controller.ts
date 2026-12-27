'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { startPlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { performContainerAction } from './perform-container-action'
import type { ContainerPendingAction } from './container-detail-utils'
import type { PlatformContainerSummary } from '@/shared/contracts/platform'

export const useContainerDetailController = (hostId: string, container: PlatformContainerSummary['container']) => {
  const t = useTranslations('platformDetails.container.actions')
  const failureText = useFailureText()
  const router = useRouter()
  const target = { hostId, id: container.id }
  const [pendingAction, setPendingAction] = useState<ContainerPendingAction | null>(null)
  const [isActing, setIsActing] = useState(false)
  const [forceRemove, setForceRemove] = useState(container.state === 'removing')

  const runAction = async () => {
    if (!pendingAction) {
      return
    }

    setIsActing(true)
    try {
      await performContainerAction(
        pendingAction,
        { ...target, applicationId: container.applicationId },
        { force: forceRemove }
      )
      toast({ title: t(pendingAction === 'remove' && forceRemove ? 'forceRemove.done' : `${pendingAction}.done`) })
      if (pendingAction === 'remove') router.push(pagePath('/admin/docker/containers'))
      else router.refresh()
      setPendingAction(null)
    } catch (error) {
      toast({
        title: t(`${pendingAction}.errorTitle`),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsActing(false)
    }
  }

  /** Starting is reversible and needs no confirmation, so it runs straight from the header. */
  const startContainer = async () => {
    setIsActing(true)
    try {
      unwrapActionResult(await startPlatformContainerAction(target))
      toast({ title: t('start.done') })
      router.refresh()
    } catch (error) {
      toast({ title: t('start.errorTitle'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsActing(false)
    }
  }

  return {
    pendingAction,
    isActing,
    forceRemove,
    setForceRemove,
    setPendingAction,
    runAction,
    startContainer
  }
}
