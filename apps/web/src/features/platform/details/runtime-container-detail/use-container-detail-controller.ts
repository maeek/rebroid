'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useRouteSection } from '@/hooks/use-route-section'
import { renamePlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { containerResourceHref, containerResourceSections } from '@/shared/model/container-resource-href'
import { forgetDockerList } from '@/shared/model/platform/seen-docker-lists'
import { pagePath } from '@/shared/navigation/path'
import { useContainerUpdates } from '../../hooks/use-container-updates'
import { useRuntimeContainerActions } from '../../hooks/use-runtime-container-actions'
import type { ContainerActionHandlers } from '../../components/use-container-action-groups'
import type { DockerResourceRef, PlatformContainer } from '@/shared/contracts/platform'

const nothing = () => undefined
const noContainers: (PlatformContainer & { hostId: string })[] = []

/** The actions of a list for the one container of a page, and what the page does when that one goes or is replaced. */
export const useContainerDetailController = (hostId: string, container: PlatformContainer) => {
  const client = useQueryClient()
  const router = useRouter()
  const view = useRouteSection(containerResourceSections)
  const target = { hostId, id: container.id }
  const row = { ...container, hostId }

  const isThis = (other: DockerResourceRef) => other.hostId === hostId && other.id === container.id
  const updates = useContainerUpdates((ended, update) => {
    // Another container has taken its place, on a page of its own.
    if (update?.phase === 'updated' && isThis(ended))
      router.replace(containerResourceHref({ hostId, id: update.containerId }, view ?? undefined))
    else router.refresh()
  })
  const actions = useRuntimeContainerActions({
    selectedContainers: noContainers,
    deselectItems: nothing,
    refresh: router.refresh,
    onRemoved: () => {
      forgetDockerList(client, 'containers')
      router.push(pagePath('/admin/docker/containers'))
    },
    startUpdates: updates.start
  })

  return {
    actions,
    handlers: {
      onInstantAction: action => void actions.runInstantAction(action, row),
      onAction: action => actions.askContainerAction(action, row),
      onRename: () => actions.renameContainer(row),
      onDuplicate: () => actions.duplicateContainer(row)
    } satisfies ContainerActionHandlers,
    job: updates.running.find(job => isThis(job.target)),
    renameTo: async (wanted: string) => {
      unwrapActionResult(await renamePlatformContainerAction({ ...target, name: wanted }))
      router.refresh()
    }
  }
}
