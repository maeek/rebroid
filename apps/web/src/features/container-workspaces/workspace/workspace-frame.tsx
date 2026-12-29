'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useRouteSection } from '@/hooks/use-route-section'
import { useFormatters } from '@/lib/use-formatters'
import {
  containerWorkspaceCondition,
  containerWorkspaceHref,
  containerWorkspacePage,
  containerWorkspaceTone,
  containerWorkspaceViewerHref,
  containerWorkspaceViews,
  type ContainerWorkspaceView
} from '@/shared/model/machines/container-workspace'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { headingTileClassName, MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { ScreenOnceShown } from '@/shared/ui/device-page/screen-once-shown'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { EphemeralBadge } from '../ephemeral-badge'
import { useWorkspacePageLabels } from './use-workspace-page-labels'
import { useWorkspaceScreen } from './use-workspace-screen'
import { containerWorkspaceViewsFor } from './workspace-views'
import type { WorkspaceWorkflowAccess } from './workspace-workflows'
import type {
  ContainerWorkspace,
  ContainerWorkspaceCatalog,
  WorkspaceTemplate
} from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

/** What the frame shares with the section below it. */
type WorkspaceFrameState = {
  workspace: ContainerWorkspace
  catalog: ContainerWorkspaceCatalog | null
  abilities: ContainerWorkspaceAbilities
  owner?: { name: string | null }
  workflows: WorkspaceWorkflowAccess | null
  changeIdleLimit?: () => void
}

const WorkspaceFrameContext = createContext<WorkspaceFrameState | null>(null)

export const useWorkspaceFrame = () => {
  const state = useContext(WorkspaceFrameContext)
  if (!state) throw new Error('A container section needs its WorkspaceFrame.')
  return state
}

export type WorkspaceFrameProps = {
  initial: ContainerWorkspace
  catalog: ContainerWorkspaceCatalog | null
  /** The templates the account may start from, or null while they could not be read. */
  templates: readonly WorkspaceTemplate[] | null
  abilities: ContainerWorkspaceAbilities
  owner?: { name: string | null }
  /** Null while the account may not run workflows, or the feature is off. */
  workflows?: WorkspaceWorkflowAccess | null
  /** The open section. Without it the frame follows the address, as it does in the container's layout. */
  view?: ContainerWorkspaceView
  children: ReactNode
}

/**
 * A container's frame: its screen on top, the heading, sections and dialogs. The layout keeps it mounted while the
 * sections change, so the screen stays connected between them.
 */
export const WorkspaceFrame = ({
  initial,
  catalog,
  templates,
  abilities,
  owner,
  workflows = null,
  view: shownSection,
  children
}: WorkspaceFrameProps) => {
  const t = useTranslations('containerWorkspaces')
  const formatters = useFormatters()
  const routeSection = useRouteSection(containerWorkspaceViews)
  const section = shownSection ?? routeSection
  const labels = useWorkspacePageLabels(section)
  const { workspace, view, startable, keepsFiles, trouble, gone, query, refresh, refreshing, actions, screen } =
    useWorkspaceScreen({
      initial,
      templates,
      abilities,
      administrator: owner !== undefined,
      workflowsHref: workflows?.mine ? containerWorkspaceHref(initial.id, 'workflows') : undefined,
      fullPageHref: containerWorkspaceViewerHref(initial.id)
    })
  const { state, name } = workspace
  const condition = containerWorkspaceCondition(workspace)
  const badge = { tone: containerWorkspaceTone(condition), label: t(`state.${condition}`) }
  return (
    <WorkspaceFrameContext
      value={{
        workspace,
        catalog,
        abilities,
        owner,
        workflows,
        changeIdleLimit: abilities.changeIdleLimit ? () => actions.ask('idleLimit', workspace) : undefined
      }}
    >
      <MachinePageLayout
        page={containerWorkspacePage(section)}
        identity={{
          key: workspace.id,
          name,
          icon: 'docker',
          color: workspace.color ?? null,
          tile: {
            heading: (
              <WorkspaceIconTile
                imageId={workspace.image.id}
                name={name}
                color={workspace.color}
                className={headingTileClassName}
                glyphClassName='size-7'
              />
            ),
            compact: (
              <WorkspaceIconTile
                imageId={workspace.image.id}
                name={name}
                color={workspace.color}
                compact
              />
            )
          },
          badge: (
            <>
              <MachineStateBadge {...badge} />
              {keepsFiles ? null : <EphemeralBadge />}
            </>
          ),
          textBadge: (
            <MachineStateBadge
              {...badge}
              variant='text'
              className='text-2xs/3'
            />
          ),
          detail: workspace.image.name,
          refresh: (
            <PlatformPageRefreshButton
              label={t('page.refresh')}
              isRefreshing={refreshing}
              refreshResult={{ version: query.dataUpdatedAt, succeeded: !query.isError }}
              onRefresh={() => void refresh()}
            />
          )
        }}
        labels={labels}
        sections={containerWorkspaceViewsFor(abilities, workflows !== null).map(id => ({
          id,
          label: t(`page.views.${id}`),
          href: containerWorkspaceHref(workspace.id, id),
          current: id === section
        }))}
        view={section}
        actions={
          <MachineHeaderActions
            name={name}
            primary={actions.primaryFor(workspace, abilities, { page: true, startable })}
            groups={actions.groupsFor(workspace, abilities, { page: true, startable })}
          />
        }
        viewer={view === 'screen' ? <ScreenOnceShown>{screen}</ScreenOnceShown> : screen}
      >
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
        {state === 'running' && workspace.stopsAt ? (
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
        {children}
      </MachinePageLayout>
      {actions.dialogs}
    </WorkspaceFrameContext>
  )
}
