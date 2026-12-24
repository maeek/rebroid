'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import {
  removePlatformContainerAction,
  startPlatformContainerAction,
  stopPlatformContainerAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { waitForApplicationStop } from '@/shared/model/applications/wait-for-application-stop'
import { pagePath } from '@/shared/navigation/path'
import type { ContainerPendingAction } from '@/features/platform/details/runtime-container-detail/container-detail-utils'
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

    const actionRunners: Record<ContainerPendingAction, () => Promise<void>> = {
      stop: async () => {
        unwrapActionResult(await stopPlatformContainerAction(target))
        toast({ title: t('stop.done') })
        router.refresh()
      },
      restart: async () => {
        const { applicationId } = container
        if (!applicationId) throw new Error('Only device runtimes can be restarted here.')
        await waitForApplicationStop(
          applicationId,
          unwrapActionResult(await requestApplicationStopAction(applicationId, { restart: true }))
        )
        unwrapActionResult(await requestApplicationStartAction(applicationId))
        toast({ title: t('restart.done') })
        router.refresh()
      },
      remove: async () => {
        unwrapActionResult(await removePlatformContainerAction(target, forceRemove))
        toast({ title: t(forceRemove ? 'forceRemove.done' : 'remove.done') })
        router.push(pagePath('/admin/docker/containers'))
      }
    }

    setIsActing(true)
    try {
      await actionRunners[pendingAction]()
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

  const closeActionDialog = (open: boolean) => {
    if (!open) {
      setPendingAction(null)
    }
  }

  return {
    pendingAction,
    isActing,
    forceRemove,
    setForceRemove,
    setPendingAction,
    runAction,
    startContainer,
    closeActionDialog
  }
}
