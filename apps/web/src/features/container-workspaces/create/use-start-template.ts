'use client'

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import {
  containerWorkspaceHref,
  containerWorkspaceListQueryKey,
  containerWorkspaceQueryKey
} from '@/shared/model/machines/container-workspace'
import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

/**
 * Starts a container from a template and opens its page, one at a time. It stays pending until that page replaces this
 * one, so that no container is made twice.
 */
export const useStartTemplate = (onFailure: (template: WorkspaceTemplate, error: unknown) => void) => {
  const router = useRouter()
  const queryClient = useQueryClient()
  /** Set at once, where the state waits for the next render. */
  const busy = useRef(false)
  const [startingId, setStartingId] = useState<string | null>(null)

  const start = async (template: WorkspaceTemplate, keepHome?: boolean) => {
    if (busy.current) return
    busy.current = true
    setStartingId(template.id)
    try {
      const result = await createContainerWorkspaceAction({
        templateId: template.id,
        ...(keepHome !== undefined && { keepHome })
      })
      if (!result.ok) throw new ActionResultError(result.error)
      queryClient.setQueryData<ContainerWorkspace>(containerWorkspaceQueryKey(result.data.id), result.data)
      void queryClient.invalidateQueries({ queryKey: containerWorkspaceListQueryKey })
      router.push(containerWorkspaceHref(result.data.id))
    } catch (error) {
      busy.current = false
      setStartingId(null)
      onFailure(template, error)
    }
  }
  return { start, startingId }
}
