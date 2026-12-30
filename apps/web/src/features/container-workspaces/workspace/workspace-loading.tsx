'use client'

import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useMayRunWorkflows } from '@/hooks/use-may-run-workflows'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStartAtTop } from '@/hooks/use-start-at-top'
import { useContainerActions } from '@/shared/machine-actions/container/use-container-actions'
import {
  containerWorkspaceHref,
  containerWorkspacePage,
  containerWorkspaceViews
} from '@/shared/model/machines/container-workspace'
import { useKnownContainer } from '@/shared/model/machines/known-machines'
import { useShellUser } from '@/shared/model/shell-user-context'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { LoadingPageRefresh } from '@/shared/ui/actions/loading-page-refresh'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineActionsWait } from '@/shared/ui/machine-actions/machine-actions-wait'
import { useWorkspaceIdentity } from './use-workspace-identity'
import { useWorkspacePageLabels } from './use-workspace-page-labels'
import { WorkspaceDetails } from './workspace-details'
import { WorkspaceSectionSkeleton } from './workspace-section-skeleton'
import { containerWorkspaceViewsFor } from './workspace-views'

/**
 * A container's page before the server has read it: its tabs, and its name, state and facts where a list of this
 * browser has them.
 */
export const WorkspaceLoading = () => {
  useStartAtTop()
  const t = useTranslations('containerWorkspaces.page.views')
  const view = useRouteSection(containerWorkspaceViews)
  const { id } = useParams<{ id?: string }>()
  const user = useShellUser()
  const abilities = containerWorkspaceAbilities(user?.permissions ?? {}, user?.isPlatformAdmin ?? false)
  const workflows = useMayRunWorkflows()
  const known = useKnownContainer(id)
  const identityOf = useWorkspaceIdentity()
  const actions = useContainerActions()
  return (
    <MachinePageLayout
      loading
      page={containerWorkspacePage(view)}
      identity={known && identityOf(known.target, known.condition, <LoadingPageRefresh />)}
      labels={useWorkspacePageLabels(view)}
      sections={containerWorkspaceViewsFor(abilities, workflows).map(section => ({
        id: section,
        label: t(section),
        href: id ? containerWorkspaceHref(id, section) : undefined,
        current: section === view
      }))}
      view={view}
      actions={
        known && (
          <MachineActionsWait waiting>
            <MachineHeaderActions
              name={known.target.name}
              primary={actions.primaryFor(known.target, abilities, { page: true })}
              groups={actions.groupsFor(known.target, abilities, { page: true })}
            />
          </MachineActionsWait>
        )
      }
      viewer={<ConsolePlayerSkeleton toolbar={known?.workspace?.state === 'running'} />}
    >
      {known?.workspace && view === 'overview' ? (
        <WorkspaceDetails
          workspace={known.workspace}
          owner={user?.isPlatformAdmin ? {} : undefined}
        />
      ) : (
        <WorkspaceSectionSkeleton view={view} />
      )}
    </MachinePageLayout>
  )
}
