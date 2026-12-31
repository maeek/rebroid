'use client'

import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  startContainerWorkspaceAction,
  stopContainerWorkspaceAction
} from '@/server/orchestrator/container-workspaces/actions'
import { containerWorkspaceListQueryKey, containerWorkspaceQueryKey } from '@/shared/model/machines/container-workspace'
import type { ActionError } from '@/shared/actions/action-result'
import type { ContainerWorkspace, ContainerWorkspaces } from '@/shared/contracts/container-workspaces'

const actions = {
  start: (id: string) => startContainerWorkspaceAction({ id }),
  /** Leaves the saved files out of this run. */
  startClean: (id: string) => startContainerWorkspaceAction({ id, start: { clean: true } }),
  stop: (id: string) => stopContainerWorkspaceAction(id)
} as const
type WorkspaceSwitch = keyof typeof actions

/** Puts a workspace that an action answered with in place of the ones the pages hold. */
export const useWorkspaceAnswer = () => {
  const queryClient = useQueryClient()
  return useCallback(
    (workspace: ContainerWorkspace) => {
      queryClient.setQueryData<ContainerWorkspace>(containerWorkspaceQueryKey(workspace.id), workspace)
      queryClient.setQueryData<ContainerWorkspaces>(
        containerWorkspaceListQueryKey,
        list =>
          list && {
            ...list,
            workspaces: list.workspaces.map(item => (item.id === workspace.id ? workspace : item))
          }
      )
    },
    [queryClient]
  )
}

/**
 * Starts and stops workspaces, one change of each at a time. The orchestrator answers before the work ends, so what
 * became of it is read with the workspace, and `onFailure` hears only of a change that was refused.
 */
export const useWorkspaceSwitch = <Workspace extends Pick<ContainerWorkspace, 'id'>>({
  onAnswer,
  onFailure
}: {
  onAnswer: (workspace: ContainerWorkspace) => void
  onFailure: (workspace: Workspace, action: WorkspaceSwitch, error: ActionError) => void
}) => {
  const [pending, setPending] = useState<ReadonlyMap<string, WorkspaceSwitch>>(new Map())
  const run = async (workspace: Workspace, action: WorkspaceSwitch) => {
    if (pending.has(workspace.id)) return
    setPending(current => new Map(current).set(workspace.id, action))
    try {
      const result = await actions[action](workspace.id)
      if (result.ok) onAnswer(result.data)
      else onFailure(workspace, action, result.error)
    } finally {
      setPending(current => {
        const next = new Map(current)
        next.delete(workspace.id)
        return next
      })
    }
  }
  return { run, pendingOf: (id: string) => pending.get(id) }
}
