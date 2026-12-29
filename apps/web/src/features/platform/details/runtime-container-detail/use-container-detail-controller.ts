'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { useRouteSection } from '@/hooks/use-route-section'
import { toast } from '@/hooks/use-toast'
import { renamePlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { containerResourceHref, containerResourceSections } from '@/shared/model/container-resource-href'
import { forgetDockerList } from '@/shared/model/platform/seen-docker-lists'
import { pagePath } from '@/shared/navigation/path'
import { useContainerUpdates } from '../../hooks/use-container-updates'
import { performContainerAction, performInstantContainerAction } from './perform-container-action'
import type { ContainerInstantAction, ContainerPendingAction } from './container-detail-utils'
import type { RenameTarget } from './rename-container-dialog'
import type { DockerResourceRef, PlatformContainer } from '@/shared/contracts/platform'

export const useContainerDetailController = (hostId: string, container: PlatformContainer) => {
  const t = useTranslations('platformDetails.container.actions')
  const client = useQueryClient()
  const router = useRouter()
  const view = useRouteSection(containerResourceSections)
  const target = { hostId, id: container.id }
  const [pendingAction, setPendingAction] = useState<ContainerPendingAction | null>(null)
  const [renaming, setRenaming] = useState<RenameTarget | null>(null)
  const [duplicating, setDuplicating] = useState<RenameTarget | null>(null)
  const { run, pending: isActing } = useAction()
  const [forceRemove, setForceRemove] = useState(container.state === 'removing')

  const name = container.names[0] ?? container.shortId
  const isThis = (other: DockerResourceRef) => other.hostId === hostId && other.id === container.id
  const updates = useContainerUpdates((ended, update) => {
    // Another container has taken its place, on a page of its own.
    if (update?.phase === 'updated' && isThis(ended))
      router.replace(containerResourceHref({ hostId, id: update.containerId }, view ?? undefined))
    else router.refresh()
  })

  const runAction = async () => {
    if (!pendingAction) {
      return
    }

    if (pendingAction === 'update') {
      await run(
        async () => {
          await updates.start([{ ...target, name }])
          setPendingAction(null)
        },
        { failed: t('update.errorTitle') }
      )
      return
    }

    await run(
      async () => {
        await performContainerAction(
          pendingAction,
          { ...target, applicationId: container.applicationId },
          { force: forceRemove }
        )
        toast({ title: t(pendingAction === 'remove' && forceRemove ? 'forceRemove.done' : `${pendingAction}.done`) })
        if (pendingAction === 'remove') {
          forgetDockerList(client, 'containers')
          router.push(pagePath('/admin/docker/containers'))
        } else {
          router.refresh()
        }
        setPendingAction(null)
      },
      { failed: t(`${pendingAction}.errorTitle`) }
    )
  }

  /** What can be undone needs no confirmation, so it runs straight from the header. */
  const runInstantAction = (action: ContainerInstantAction) =>
    run(
      async () => {
        await performInstantContainerAction(action, target)
        toast({ title: t(`${action}.done`) })
        router.refresh()
      },
      { failed: t(`${action}.errorTitle`) }
    )

  return {
    pendingAction,
    isActing,
    forceRemove,
    setForceRemove,
    setPendingAction,
    runAction,
    runInstantAction,
    job: updates.running.find(job => isThis(job.target)),
    renaming,
    rename: () => setRenaming({ ...target, name }),
    renameTo: async (wanted: string) => {
      unwrapActionResult(await renamePlatformContainerAction(target, wanted))
      router.refresh()
    },
    closeRename: () => setRenaming(null),
    duplicating,
    duplicate: () => setDuplicating({ ...target, name }),
    closeDuplicate: () => setDuplicating(null),
    refresh: router.refresh
  }
}
