'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { getBff } from '@/lib/http/bff'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { useContainerActions } from '@/shared/machine-actions/container/use-container-actions'
import { orchestratorErrorMessageKey } from '@/shared/model/failures/orchestrator-error'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import {
  containerWorkspaceKeepsFiles,
  containerWorkspaceQueryKey,
  containerWorkspaceRecentId,
  containerWorkspacesBffPath,
  containerWorkspaceSwitch
} from '@/shared/model/machines/container-workspace'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { WorkspaceScreen } from '@/shared/ui/stream-frame/workspace-screen'
import { stageView } from './stage-view'
import { WorkspaceStage } from './workspace-stage'
import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { Route } from 'next'

const refusalPrefix = 'errors.orchestrator.'

const isGone = (error: unknown) => error instanceof ActionResultError && error.failure.code === 'not_found'

/** The orchestrator's code of a refused change, which its translated message is filed under. */
const codeOf = ({ messageKey }: ActionError) =>
  messageKey?.startsWith(refusalPrefix) ? messageKey.slice(refusalPrefix.length) : null

const useWorkspace = (initial: ContainerWorkspace) =>
  useQuery({
    queryKey: containerWorkspaceQueryKey(initial.id),
    queryFn: ({ signal }) =>
      getBff<ContainerWorkspace>(`${containerWorkspacesBffPath}/${encodeURIComponent(initial.id)}`, signal),
    initialData: initial,
    retry: (failures, error) => failures < 1 && !isGone(error),
    ...useLiveQueryOptions(['container-workspaces'], 5_000)
  })

/** What kept the workspace from its last change, in the active language. */
const useTrouble = (workspace: ContainerWorkspace, refused: ActionError | null, administrator: boolean) => {
  const t = useTranslations()
  const failureText = useFailureText()
  if (refused) return { code: codeOf(refused), text: failureText.message(new ActionResultError(refused)) }
  if (!workspace.problem) return null
  const { code, message } = workspace.problem
  // An administrator chose the image, and only the orchestrator's own words name the versions.
  if (administrator && code === 'workspace_image_unsupported') return { code, text: message }
  const messageKey = orchestratorErrorMessageKey(code)
  return { code, text: messageKey ? asDynamicTranslator(t)(messageKey) : message }
}

/** A container as it changes, with its screen or what stands in its place, for its page and its viewer window. */
export const useWorkspaceScreen = ({
  initial,
  templates,
  abilities,
  administrator,
  workflowsHref,
  fullPageHref
}: {
  initial: ContainerWorkspace
  /** The templates the account may start from, or null while they could not be read. */
  templates: readonly WorkspaceTemplate[] | null
  abilities: ContainerWorkspaceAbilities
  administrator: boolean
  /** Where the account finds the runs of its workflows on the container. */
  workflowsHref?: Route
  /** Where the screen has a window of its own. Omit it there. */
  fullPageHref?: Route
}) => {
  const router = useRouter()
  const query = useWorkspace(initial)
  const workspace = query.data
  const { state, name } = workspace
  const keepsFiles = containerWorkspaceKeepsFiles(workspace)
  const template = templates?.find(({ id }) => id === workspace.template?.id)
  const [refused, setRefused] = useState<ActionError | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  // A refusal is about the stopped workspace it was given for.
  if (refused && state !== 'stopped') setRefused(null)
  const running = state === 'running'
  const [onScreen, setOnScreen] = useState(running)
  if (state !== 'unknown' && onScreen !== running) setOnScreen(running)

  const gone = isGone(query.error)
  const leave = useEffectEvent(() => router.replace(pagePath('/machines')))
  useEffect(() => {
    if (gone) leave()
  }, [gone])

  useEffect(() => rememberRecentApp(containerWorkspaceRecentId(initial.id)), [initial.id])

  const trouble = useTrouble(workspace, refused, administrator)
  const view = stageView(workspace, {
    trouble,
    withdrawn: templates !== null && !template,
    unreadable: template?.management?.settings === null,
    firewallMissing: template?.needsFirewall ?? false,
    mayOpen: abilities.open,
    onScreen
  })
  const startable =
    containerWorkspaceSwitch(workspace) === 'start' &&
    view !== 'templateDeleted' &&
    view !== 'serverRemoved' &&
    view !== 'withdrawn' &&
    view !== 'templateUnreadable'
  const actions = useContainerActions({
    onStartRefused: (_, error) => setRefused(error),
    onDeleted: () => router.replace(pagePath('/machines'))
  })
  const pending = actions.pendingOf(workspace.id)

  const refresh = async () => {
    setRefreshing(true)
    setRefused(null)
    // Reads the images, the templates and the firewall again too.
    router.refresh()
    await query.refetch()
    setRefreshing(false)
  }

  const screen =
    view === 'screen' ? (
      <WorkspaceScreen
        workspaceId={workspace.id}
        name={name}
        canControl={abilities.control}
        running
        usedByWorkflow={workspace.usedByWorkflow}
        workflowsHref={workflowsHref}
        fullPageHref={fullPageHref}
        onEnded={() => void query.refetch()}
      />
    ) : (
      <WorkspaceStage
        name={name}
        view={view}
        pull={workspace.pull}
        keepsFiles={keepsFiles}
        reason={trouble?.text ?? null}
        starting={pending === 'start' || pending === 'startClean' ? pending : null}
        onStart={
          abilities.operate && startable
            ? action => {
                setRefused(null)
                void actions.run(workspace, action)
              }
            : undefined
        }
      />
    )
  return { workspace, view, startable, keepsFiles, trouble, gone, query, refresh, refreshing, actions, screen }
}
