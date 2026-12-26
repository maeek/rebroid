'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { IconPlayerStop, IconRestore, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { orchestratorErrorMessageKey } from '@/shared/model/failures/orchestrator-error'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import {
  containerWorkspaceCondition,
  containerWorkspaceKeepsFiles,
  containerWorkspaceQueryKey,
  containerWorkspaceRecentId,
  containerWorkspacesBffPath,
  containerWorkspaceSwitch,
  containerWorkspaceTone
} from '@/shared/model/machines/container-workspace'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { WorkspaceScreen } from '@/shared/ui/stream-frame/workspace-screen'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import { StopWorkspaceDialog } from '../stop-workspace-dialog'
import { useWorkspaceAnswer, useWorkspaceSwitch } from '../use-workspace-switch'
import { DeleteWorkspaceDialog } from './delete-workspace-dialog'
import { IdleLimitDialog } from './idle-limit-dialog'
import { ResetHomeDialog } from './reset-home-dialog'
import { stageView } from './stage-view'
import { WorkspaceDetails } from './workspace-details'
import { WorkspaceStage } from './workspace-stage'
import type {
  ContainerWorkspace,
  ContainerWorkspaceCatalog,
  WorkspaceTemplate
} from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

const page = '/machines/containers/[id]'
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

/** One container workspace: its screen first, then what it is and what it may use. */
export const WorkspacePage = ({
  initial,
  catalog,
  templates,
  abilities,
  owner
}: {
  initial: ContainerWorkspace
  catalog: ContainerWorkspaceCatalog | null
  /** The templates the account may start from, or null while they could not be read. */
  templates: readonly WorkspaceTemplate[] | null
  abilities: ContainerWorkspaceAbilities
  owner?: { name: string | null }
}) => {
  const t = useTranslations('containerWorkspaces')
  const router = useRouter()
  const failureText = useFailureText()
  const formatters = useFormatters()
  const query = useWorkspace(initial)
  const workspace = query.data
  const { state, name } = workspace
  const keepsFiles = containerWorkspaceKeepsFiles(workspace)
  const template = templates?.find(({ id }) => id === workspace.template?.id)
  const [refused, setRefused] = useState<ActionError | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [changingIdleLimit, setChangingIdleLimit] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const answer = useWorkspaceAnswer()
  const { run, pendingOf } = useWorkspaceSwitch((_, action, error) => {
    if (action !== 'stop') setRefused(error)
    else failureText.toast(t('actions.stopFailed', { name }), new ActionResultError(error))
  })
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

  const trouble = useTrouble(workspace, refused, owner !== undefined)
  const view = stageView(workspace, {
    trouble,
    withdrawn: templates !== null && !template,
    unreadable: template?.management?.settings === null,
    firewallMissing: template?.needsFirewall ?? false,
    mayOpen: abilities.open,
    onScreen
  })
  const condition = containerWorkspaceCondition(workspace)
  const change = abilities.operate ? containerWorkspaceSwitch(workspace) : null
  const pending = pendingOf(workspace.id)

  const startable =
    change === 'start' && view !== 'templateDeleted' && view !== 'withdrawn' && view !== 'templateUnreadable'

  const refresh = async () => {
    setRefreshing(true)
    setRefused(null)
    // Reads the images, the templates and the firewall again too.
    router.refresh()
    await query.refetch()
    setRefreshing(false)
  }

  return (
    <StandardPage>
      <MachineDocumentIdentity
        title={name}
        icon='docker'
      />
      <PageHeader
        page={page}
        title={name}
        leading={<WorkspaceIconTile imageId={workspace.image.id} />}
        badges={
          <>
            <MachineStateBadge
              tone={containerWorkspaceTone(condition)}
              label={t(`state.${condition}`)}
            />
            {keepsFiles ? null : <EphemeralBadge />}
          </>
        }
        breadcrumbRefresh={
          <PlatformPageRefreshButton
            label={t('page.refresh')}
            isRefreshing={refreshing}
            refreshResult={{ version: query.dataUpdatedAt, succeeded: !query.isError }}
            onRefresh={() => void refresh()}
          />
        }
        actions={
          abilities.operate ? (
            <>
              {change === 'stop' ? (
                <MutationButton
                  variant='secondary'
                  pending={pending === 'stop'}
                  pendingLabel={t('actions.stopping')}
                  onClick={() => {
                    if (keepsFiles) void run(workspace, 'stop')
                    else setStopping(true)
                  }}
                >
                  <IconPlayerStop aria-hidden />
                  {t('actions.stop')}
                </MutationButton>
              ) : null}
              {state === 'stopped' && workspace.keepsHome ? (
                <Button
                  variant='secondary'
                  disabled={pending !== undefined}
                  onClick={() => setResetting(true)}
                >
                  <IconRestore aria-hidden />
                  {t('reset.action')}
                </Button>
              ) : null}
              <Button
                variant='secondary'
                disabled={state === 'removing'}
                onClick={() => setDeleting(true)}
              >
                <IconTrash aria-hidden />
                {t('actions.delete')}
              </Button>
            </>
          ) : null
        }
      />
      <PageContent>
        {view === 'screen' ? (
          <WorkspaceScreen
            workspaceId={workspace.id}
            name={name}
            canControl={abilities.control}
            running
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
              startable
                ? action => {
                    setRefused(null)
                    void run(workspace, action)
                  }
                : undefined
            }
          />
        )}
        {query.isError && !gone ? (
          <Notice
            tone='warning'
            title={t('page.updateFailed.title')}
            description={t('page.updateFailed.description')}
          />
        ) : null}
        {view === 'screen' && state === 'unknown' ? (
          <Notice
            tone='warning'
            title={t('page.stage.unknown.title')}
            description={t('page.stage.unknown.description')}
          />
        ) : null}
        {running && workspace.stopsAt ? (
          <Notice
            tone='info'
            title={t('page.stoppingSoon.title', { time: formatters.clockTime(new Date(workspace.stopsAt)) })}
            description={t(keepsFiles ? 'page.stoppingSoon.description' : 'page.stoppingSoon.descriptionWithFiles')}
          />
        ) : null}
        {trouble && state !== 'stopped' ? (
          <Notice
            tone='warning'
            title={t('page.changeFailed')}
            description={trouble.text}
          />
        ) : null}
        <WorkspaceDetails
          workspace={workspace}
          catalog={catalog}
          owner={owner}
          onChangeIdleLimit={abilities.changeIdleLimit ? () => setChangingIdleLimit(true) : undefined}
        />
      </PageContent>
      <StopWorkspaceDialog
        workspace={stopping && change === 'stop' ? workspace : null}
        pending={pending === 'stop'}
        onClose={() => setStopping(false)}
        onConfirm={() => void run(workspace, 'stop').then(() => setStopping(false))}
      />
      {abilities.changeIdleLimit ? (
        <IdleLimitDialog
          workspace={workspace}
          open={changingIdleLimit}
          onOpenChange={setChangingIdleLimit}
          onSaved={answer}
        />
      ) : null}
      {abilities.operate && workspace.keepsHome ? (
        <ResetHomeDialog
          workspace={workspace}
          open={resetting}
          onOpenChange={setResetting}
          onReset={answer}
        />
      ) : null}
      {abilities.operate ? (
        <DeleteWorkspaceDialog
          workspace={workspace}
          open={deleting}
          onOpenChange={setDeleting}
          onDeleted={removed => {
            answer(removed)
            toast({ title: t('delete.started', { name }), variant: 'info' })
            router.replace(pagePath('/machines'))
          }}
        />
      ) : null}
    </StandardPage>
  )
}

export const WorkspacePageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('containerWorkspaces.page')
  return (
    <StandardPage>
      <PageHeader page={page} />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailed.title')}
          description={t('loadFailed.description')}
          backAction={{ label: t('backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
